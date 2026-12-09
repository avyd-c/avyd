import { ConflictException, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { MediaController } from './media.controller';
import { ResponseFactory } from 'src/common/response/response.factory';
import { MessageResult, PaginatedResult } from 'src/common/response/result';

const ownerId = randomUUID();
const mediaId = randomUUID();

function setup() {
  const mediaService = {
    create: jest.fn(),
    list: jest.fn(),
    remove: jest.fn(),
    removeMany: jest.fn(),
    getOne: jest.fn(),
    stats: jest.fn(),
    update: jest.fn(),
  };
  const controller = new MediaController(
    mediaService as never,
    new ResponseFactory(),
  );
  return { controller, mediaService };
}

function mediaView(overrides: Record<string, unknown> = {}) {
  return {
    id: mediaId,
    owner: ownerId,
    filename: '0f9a.jpg',
    mimetype: 'image/jpeg',
    size: 184320,
    width: 1200,
    height: 800,
    folder: null,
    tags: [],
    path: './uploads/media/0f9a.jpg',
    ...overrides,
  };
}

describe('MediaController', () => {
  describe('create', () => {
    it('records the upload with a message key, never a rendered sentence', async () => {
      const { controller, mediaService } = setup();
      mediaService.create.mockResolvedValue(mediaView());
      const dto = { file: './uploads/media/0f9a.jpg' } as never;

      const result = await controller.create(dto, { userId: ownerId } as never);

      expect(mediaService.create).toHaveBeenCalledWith(ownerId, dto);
      expect(result).toBeInstanceOf(MessageResult);
      expect(result.messageKey).toBe('media.created');
      expect(result.data).toMatchObject({ id: mediaId });
    });

    it("scopes an employee's upload to the tenant owner, not the employee", async () => {
      // Employees authenticate with their own userId but their files belong
      // to the business owner; otherwise the owner's library never sees them.
      const { controller, mediaService } = setup();
      mediaService.create.mockResolvedValue(mediaView());
      const dto = { file: './uploads/media/0f9a.jpg' } as never;
      const employeeId = randomUUID();

      await controller.create(dto, {
        userId: employeeId,
        ownerId,
      } as never);

      expect(mediaService.create).toHaveBeenCalledWith(ownerId, dto);
    });
  });

  describe('list', () => {
    it('returns the page as data plus pagination meta', async () => {
      const { controller, mediaService } = setup();
      mediaService.list.mockResolvedValue({
        items: [mediaView()],
        total: 1,
      });
      const query = { pageNumber: 1, pageSize: 20 } as never;

      const result = await controller.list(query, { userId: ownerId } as never);

      expect(mediaService.list).toHaveBeenCalledWith(ownerId, query);
      expect(result).toBeInstanceOf(PaginatedResult);
      expect(result).toMatchObject({ page: 1, limit: 20, total: 1 });
    });

    it('lists the tenant library for an employee caller', async () => {
      const { controller, mediaService } = setup();
      mediaService.list.mockResolvedValue({ items: [], total: 0 });
      const query = { pageNumber: 1, pageSize: 20 } as never;

      await controller.list(query, {
        userId: randomUUID(),
        ownerId,
      } as never);

      expect(mediaService.list).toHaveBeenCalledWith(ownerId, query);
    });
  });

  describe('remove', () => {
    it('deletes by a validated id param with a message key', async () => {
      const { controller, mediaService } = setup();
      mediaService.remove.mockResolvedValue(mediaId);

      const result = await controller.remove(
        { id: mediaId } as never,
        { userId: ownerId } as never,
      );

      expect(mediaService.remove).toHaveBeenCalledWith(ownerId, mediaId);
      expect(result).toBeInstanceOf(MessageResult);
      expect(result.messageKey).toBe('media.deleted');
      expect(result.data).toBe(mediaId);
    });

    it("scopes an employee's delete to the tenant owner", async () => {
      const { controller, mediaService } = setup();
      mediaService.remove.mockResolvedValue(mediaId);

      await controller.remove(
        { id: mediaId } as never,
        {
          userId: randomUUID(),
          ownerId,
        } as never,
      );

      expect(mediaService.remove).toHaveBeenCalledWith(ownerId, mediaId);
    });

    it('propagates a foreign id as 404 without a rendered message', async () => {
      const { controller, mediaService } = setup();
      mediaService.remove.mockRejectedValue(
        new NotFoundException('media.media_not_found'),
      );

      const failure = controller.remove(
        { id: randomUUID() } as never,
        { userId: ownerId } as never,
      );

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('media.media_not_found');
    });
  });

  describe('removeMany', () => {
    it('deletes the requested batch with the delete-many message key', async () => {
      const { controller, mediaService } = setup();
      const ids = [randomUUID(), randomUUID()];
      mediaService.removeMany.mockResolvedValue({ deleted: 2 });
      const dto = { ids } as never;

      const result = await controller.removeMany(dto, {
        userId: ownerId,
      } as never);

      expect(mediaService.removeMany).toHaveBeenCalledWith(ownerId, ids);
      expect(result).toBeInstanceOf(MessageResult);
      expect(result.messageKey).toBe('media.deleted_many');
      expect(result.data).toEqual({ deleted: 2 });
    });

    it("scopes an employee's batch delete to the tenant owner", async () => {
      const { controller, mediaService } = setup();
      const employeeId = randomUUID();
      const ids = [randomUUID()];
      mediaService.removeMany.mockResolvedValue({ deleted: 1 });
      const dto = { ids } as never;

      await controller.removeMany(dto, {
        userId: employeeId,
        ownerId,
      } as never);

      expect(mediaService.removeMany).toHaveBeenCalledWith(ownerId, ids);
      expect(mediaService.removeMany).not.toHaveBeenCalledWith(employeeId, ids);
    });

    it('propagates an in-use batch as 409 without a rendered message', async () => {
      const { controller, mediaService } = setup();
      const ids = [randomUUID()];
      mediaService.removeMany.mockRejectedValue(
        new ConflictException('media.media_in_use'),
      );
      const dto = { ids } as never;

      const failure = controller.removeMany(dto, {
        userId: ownerId,
      } as never);

      await expect(failure).rejects.toBeInstanceOf(ConflictException);
      await expect(failure).rejects.toThrow('media.media_in_use');
    });
  });

  describe('getOne', () => {
    it('returns one owned file scoped to the tenant', async () => {
      const { controller, mediaService } = setup();
      mediaService.getOne.mockResolvedValue(mediaView());

      const result = await controller.getOne(
        { id: mediaId } as never,
        { userId: randomUUID(), ownerId } as never,
      );

      expect(mediaService.getOne).toHaveBeenCalledWith(ownerId, mediaId);
      expect(result.data).toMatchObject({ id: mediaId });
    });
  });

  describe('stats', () => {
    it('reports count, bytes and the storage ceiling for the tenant library', async () => {
      const { controller, mediaService } = setup();
      mediaService.stats.mockResolvedValue({
        count: 2,
        bytes: 100,
        limitBytes: 5_000,
      });

      const result = await controller.stats({
        userId: randomUUID(),
        ownerId,
      } as never);

      expect(mediaService.stats).toHaveBeenCalledWith(ownerId);
      expect(result.data).toEqual({
        count: 2,
        bytes: 100,
        limitBytes: 5_000,
      });
    });

    it('passes a null ceiling through to the wire unchanged', async () => {
      const { controller, mediaService } = setup();
      mediaService.stats.mockResolvedValue({
        count: 0,
        bytes: 0,
        limitBytes: null,
      });

      const result = await controller.stats({ userId: ownerId } as never);

      expect(result.data).toEqual({ count: 0, bytes: 0, limitBytes: null });
    });
  });

  describe('update', () => {
    it('patches labels with a message key', async () => {
      const { controller, mediaService } = setup();
      mediaService.update.mockResolvedValue(mediaView({ folder: 'hero' }));
      const dto = { id: mediaId, folder: 'hero' } as never;

      const result = await controller.update(dto, {
        userId: ownerId,
      } as never);

      expect(mediaService.update).toHaveBeenCalledWith(ownerId, dto);
      expect(result).toBeInstanceOf(MessageResult);
      expect(result.messageKey).toBe('media.updated');
    });
  });
});
