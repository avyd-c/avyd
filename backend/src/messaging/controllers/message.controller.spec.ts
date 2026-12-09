import { NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { ResponseFactory } from 'src/common/response/response.factory';
import {
  DataResult,
  MessageResult,
  PaginatedResult,
} from 'src/common/response/result';
import { MessageController } from './message.controller';

const ownerId = randomUUID();
const messageId = randomUUID();

function messageView(overrides: Record<string, unknown> = {}) {
  return {
    id: messageId,
    title: 'ساعت کاری',
    body: 'امروز تا ساعت ۲۳ باز هستیم.',
    kind: 'info',
    isRead: false,
    createdAt: new Date('2026-01-01T10:00:00.000Z'),
    updatedAt: new Date('2026-01-01T10:00:00.000Z'),
    ...overrides,
  };
}

function setup() {
  const messageService = {
    listMessages: jest.fn(),
    getMessage: jest.fn(),
    createMessage: jest.fn(),
    updateMessage: jest.fn(),
    deleteMessage: jest.fn(),
  };
  const results = new ResponseFactory();
  const controller = new MessageController(messageService as never, results);
  return { controller, messageService };
}

describe('MessageController', () => {
  it('lists the owner page as paginated data', async () => {
    const { controller, messageService } = setup();
    messageService.listMessages.mockResolvedValue({
      items: [messageView()],
      total: 1,
    });
    const query = { pageNumber: 1, pageSize: 20 } as never;

    const result = await controller.listMessages(query, {
      userId: ownerId,
    } as never);

    expect(messageService.listMessages).toHaveBeenCalledWith(ownerId, query);
    expect(result).toBeInstanceOf(PaginatedResult);
    expect(result).toMatchObject({ page: 1, limit: 20, total: 1 });
  });

  it('prefers ownerId over userId when both are present', async () => {
    const { controller, messageService } = setup();
    messageService.getMessage.mockResolvedValue(messageView());
    const employeeId = randomUUID();

    await controller.getMessage(
      { id: messageId } as never,
      {
        userId: employeeId,
        ownerId,
      } as never,
    );

    // Ownership lives in the service; the controller only forwards the owner
    // scope, never compares it.
    expect(messageService.getMessage).toHaveBeenCalledWith(ownerId, messageId);
  });

  it('reads one message as plain data', async () => {
    const { controller, messageService } = setup();
    messageService.getMessage.mockResolvedValue(messageView());

    const result = await controller.getMessage(
      { id: messageId } as never,
      {
        userId: ownerId,
      } as never,
    );

    expect(messageService.getMessage).toHaveBeenCalledWith(ownerId, messageId);
    expect(result).toBeInstanceOf(DataResult);
    expect((result as DataResult<unknown>).data).toMatchObject({
      id: messageId,
    });
  });

  it('creates a message with a message key', async () => {
    const { controller, messageService } = setup();
    messageService.createMessage.mockResolvedValue(messageView());
    const dto = { title: 'x', body: 'y' } as never;

    const result = await controller.createMessage(dto, {
      userId: ownerId,
    } as never);

    expect(messageService.createMessage).toHaveBeenCalledWith(ownerId, dto);
    expect(result).toBeInstanceOf(MessageResult);
    expect((result as MessageResult<unknown>).messageKey).toBe(
      'message.message_created',
    );
  });

  it('updates a message with a message key', async () => {
    const { controller, messageService } = setup();
    messageService.updateMessage.mockResolvedValue(messageView());
    const dto = { messageId, title: 'جدید' } as never;

    const result = await controller.updateMessage(dto, {
      userId: ownerId,
    } as never);

    expect(messageService.updateMessage).toHaveBeenCalledWith(ownerId, dto);
    expect(result).toBeInstanceOf(MessageResult);
    expect((result as MessageResult<unknown>).messageKey).toBe(
      'message.message_updated',
    );
  });

  it('deletes a message with a message key', async () => {
    const { controller, messageService } = setup();
    messageService.deleteMessage.mockResolvedValue({ id: messageId });

    const result = await controller.deleteMessage(
      { id: messageId } as never,
      {
        userId: ownerId,
      } as never,
    );

    expect(messageService.deleteMessage).toHaveBeenCalledWith(
      ownerId,
      messageId,
    );
    expect(result).toBeInstanceOf(MessageResult);
    expect((result as MessageResult<unknown>).messageKey).toBe(
      'message.message_deleted',
    );
  });

  it('propagates an unknown id as 404 with the raw key', async () => {
    const { controller, messageService } = setup();
    messageService.getMessage.mockRejectedValue(
      new NotFoundException('message.message_not_found'),
    );

    const failure = controller.getMessage(
      { id: messageId } as never,
      {
        userId: ownerId,
      } as never,
    );

    await expect(failure).rejects.toBeInstanceOf(NotFoundException);
    await expect(failure).rejects.toThrow('message.message_not_found');
  });
});
