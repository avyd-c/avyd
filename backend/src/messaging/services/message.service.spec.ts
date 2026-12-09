import { NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import {
  LEGACY_ORDER_STATUS_TITLE_PREFIX,
  MessageService,
} from './message.service';

const ownerId = randomUUID();
const strangerId = randomUUID();
const messageId = randomUUID();

function setup() {
  const messageRepository = {
    create: jest.fn(),
    findById: jest.fn(),
    findByUser: jest.fn(),
    updateById: jest.fn(),
    deleteById: jest.fn(),
  };
  const service = new MessageService(messageRepository as never);
  return { service, messageRepository };
}

/** A stored Message row, as the repository returns it. */
function messageDoc(overrides: Record<string, unknown> = {}) {
  return {
    id: messageId,
    userId: ownerId,
    title: 'ساعت کاری',
    body: 'امروز تا ساعت ۲۳ باز هستیم.',
    kind: 'info',
    isRead: false,
    createdAt: new Date('2026-01-01T10:00:00.000Z'),
    updatedAt: new Date('2026-01-01T10:00:00.000Z'),
    ...overrides,
  };
}

describe('MessageService', () => {
  describe('createMessage', () => {
    it('creates a message defaulting kind to info', async () => {
      const { service, messageRepository } = setup();
      messageRepository.create.mockImplementation((data: unknown) =>
        Promise.resolve({
          ...(data as Record<string, unknown>),
          id: messageId,
          isRead: false,
          createdAt: new Date(),
          updatedAt: new Date(),
        }),
      );
      const dto = { title: 'ساعت کاری', body: 'امروز باز هستیم.' } as never;

      const result = await service.createMessage(ownerId, dto);

      expect(messageRepository.create).toHaveBeenCalledWith({
        userId: ownerId,
        title: 'ساعت کاری',
        body: 'امروز باز هستیم.',
        kind: 'info',
      });
      expect(result).toMatchObject({
        title: 'ساعت کاری',
        body: 'امروز باز هستیم.',
        kind: 'info',
        isRead: false,
      });
    });

    it('keeps an explicit kind instead of the default', async () => {
      const { service, messageRepository } = setup();
      messageRepository.create.mockImplementation((data: unknown) =>
        Promise.resolve({
          ...(data as Record<string, unknown>),
          id: messageId,
          isRead: false,
          createdAt: new Date(),
          updatedAt: new Date(),
        }),
      );
      const dto = {
        title: 'تخفیف',
        body: '۲۰٪ تخفیف.',
        kind: 'promotion',
      } as never;

      const result = await service.createMessage(ownerId, dto);

      expect(messageRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ kind: 'promotion' }),
      );
      expect(result.kind).toBe('promotion');
    });

    it('propagates a persistence failure without shaping a response', async () => {
      const { service, messageRepository } = setup();
      messageRepository.create.mockRejectedValue(new Error('postgres down'));
      const dto = { title: 'x', body: 'y' } as never;

      await expect(service.createMessage(ownerId, dto)).rejects.toThrow(
        'postgres down',
      );
    });
  });

  describe('getMessage', () => {
    it('returns one owned message with the fixed response key set', async () => {
      const { service, messageRepository } = setup();
      messageRepository.findById.mockResolvedValue(messageDoc());

      const result = await service.getMessage(ownerId, messageId);

      expect(messageRepository.findById).toHaveBeenCalledWith(messageId);
      expect(Object.keys(result).sort()).toEqual([
        'body',
        'createdAt',
        'id',
        'isRead',
        'kind',
        'title',
        'updatedAt',
      ]);
      expect(result).toMatchObject({
        id: messageId,
        title: 'ساعت کاری',
        kind: 'info',
        isRead: false,
      });
    });

    it('reports a foreign message as not-found, never forbidden', async () => {
      const { service, messageRepository } = setup();
      messageRepository.findById.mockResolvedValue(
        messageDoc({ userId: strangerId }),
      );

      const failure = service.getMessage(ownerId, messageId);

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('message.message_not_found');
    });

    it('reports a missing message as not-found', async () => {
      const { service, messageRepository } = setup();
      messageRepository.findById.mockResolvedValue(null);

      const failure = service.getMessage(ownerId, messageId);

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('message.message_not_found');
    });
  });

  describe('updateMessage', () => {
    it('applies a partial patch through the owner-scoped write', async () => {
      const { service, messageRepository } = setup();
      messageRepository.findById.mockResolvedValue(messageDoc());
      messageRepository.updateById.mockResolvedValue(
        messageDoc({ title: 'ساعت کاری جدید', isRead: true }),
      );
      const dto = {
        messageId,
        title: 'ساعت کاری جدید',
        isRead: true,
      } as never;

      const result = await service.updateMessage(ownerId, dto);

      // Only the supplied fields are written; untouched columns stay as they
      // were, and the write is scoped by the owner.
      expect(messageRepository.updateById).toHaveBeenCalledWith(
        ownerId,
        messageId,
        { title: 'ساعت کاری جدید', isRead: true },
      );
      expect(result).toMatchObject({ title: 'ساعت کاری جدید', isRead: true });
      expect(result.body).toBe('امروز تا ساعت ۲۳ باز هستیم.');
      expect(result.kind).toBe('info');
    });

    it('refuses a foreign message without writing', async () => {
      const { service, messageRepository } = setup();
      messageRepository.findById.mockResolvedValue(
        messageDoc({ userId: strangerId }),
      );
      const dto = { messageId, title: 'جعلی' } as never;

      const failure = service.updateMessage(ownerId, dto);

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('message.message_not_found');
      expect(messageRepository.updateById).not.toHaveBeenCalled();
      expect(messageRepository.deleteById).not.toHaveBeenCalled();
    });

    it('refuses a missing message without writing', async () => {
      const { service, messageRepository } = setup();
      messageRepository.findById.mockResolvedValue(null);
      const dto = { messageId, title: 'جعلی' } as never;

      await expect(service.updateMessage(ownerId, dto)).rejects.toThrow(
        'message.message_not_found',
      );
      expect(messageRepository.updateById).not.toHaveBeenCalled();
      expect(messageRepository.create).not.toHaveBeenCalled();
    });

    it('answers 404 when the row disappears before the write', async () => {
      const { service, messageRepository } = setup();
      messageRepository.findById.mockResolvedValue(messageDoc());
      messageRepository.updateById.mockResolvedValue(null);
      const dto = { messageId, title: 'جدید' } as never;

      await expect(service.updateMessage(ownerId, dto)).rejects.toThrow(
        'message.message_not_found',
      );
    });
  });

  describe('deleteMessage', () => {
    it('deletes an owned message and returns its id', async () => {
      const { service, messageRepository } = setup();
      messageRepository.findById.mockResolvedValue(messageDoc());
      messageRepository.deleteById.mockResolvedValue({ deletedCount: 1 });

      const result = await service.deleteMessage(ownerId, messageId);

      expect(messageRepository.deleteById).toHaveBeenCalledWith(
        ownerId,
        messageId,
      );
      expect(result).toEqual({ id: messageId });
    });

    it('refuses a foreign message without deleting', async () => {
      const { service, messageRepository } = setup();
      messageRepository.findById.mockResolvedValue(
        messageDoc({ userId: strangerId }),
      );

      const failure = service.deleteMessage(ownerId, messageId);

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('message.message_not_found');
      expect(messageRepository.deleteById).not.toHaveBeenCalled();
    });

    it('reports a missing message as not-found without deleting', async () => {
      const { service, messageRepository } = setup();
      messageRepository.findById.mockResolvedValue(null);

      await expect(service.deleteMessage(ownerId, messageId)).rejects.toThrow(
        'message.message_not_found',
      );
      expect(messageRepository.deleteById).not.toHaveBeenCalled();
    });

    it('answers 404 when the last owner-scoped delete matched nothing', async () => {
      const { service, messageRepository } = setup();
      messageRepository.findById.mockResolvedValue(messageDoc());
      messageRepository.deleteById.mockResolvedValue({ deletedCount: 0 });

      await expect(service.deleteMessage(ownerId, messageId)).rejects.toThrow(
        'message.message_not_found',
      );
    });
  });

  describe('listMessages', () => {
    it('lists the owner page with the requested filters', async () => {
      const { service, messageRepository } = setup();
      messageRepository.findByUser.mockResolvedValue({
        messages: [messageDoc()],
        total: 1,
      });
      const query = {
        kind: 'info',
        isRead: false,
        search: 'ساعت',
        pageNumber: 2,
        pageSize: 10,
      } as never;

      const result = await service.listMessages(ownerId, query);

      // The inbox is mandatory/system notices only; order changes are read
      // from the order feed, so the legacy rows are filtered, never deleted.
      expect(messageRepository.findByUser).toHaveBeenCalledWith(ownerId, {
        kind: 'info',
        isRead: false,
        search: 'ساعت',
        excludeTitlePrefix: LEGACY_ORDER_STATUS_TITLE_PREFIX,
        skip: 10,
        limit: 10,
      });
      expect(result.total).toBe(1);
      expect(result.items).toHaveLength(1);
      expect(result.items[0]).toMatchObject({ id: messageId });
    });

    it('never leaks another owner row into the listing', async () => {
      const { service, messageRepository } = setup();
      messageRepository.findByUser.mockResolvedValue({
        messages: [],
        total: 0,
      });
      const query = { pageNumber: 1, pageSize: 20 } as never;

      await service.listMessages(ownerId, query);

      // Scoped to the caller's own rows: the repository receives the owner id
      // first, and no single-document read runs for a list.
      expect(messageRepository.findByUser).toHaveBeenCalledWith(
        ownerId,
        expect.anything(),
      );
      expect(messageRepository.findById).not.toHaveBeenCalled();
    });
  });
});
