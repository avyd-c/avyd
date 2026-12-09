import { randomUUID } from 'crypto';
import { RatingsRepository } from './ratings.repository';

const ownerId = randomUUID();

function setup() {
  const rating = {
    upsert: jest.fn(),
    findMany: jest.fn(),
    findUnique: jest.fn(),
    updateMany: jest.fn(),
  };
  const prisma = { rating };
  rating.findMany.mockResolvedValue([]);
  rating.findUnique.mockResolvedValue(null);
  rating.updateMany.mockResolvedValue({ count: 1 });

  const repository = new RatingsRepository(prisma as never);
  return { repository, prisma, rating };
}

function storedRating(overrides: Record<string, unknown> = {}) {
  return {
    id: randomUUID(),
    itemId: randomUUID(),
    deviceId: 'device-1',
    stars: 5,
    comment: 'عالی بود',
    visible: true,
    createdAt: new Date('2026-02-01T10:00:00Z'),
    updatedAt: new Date('2026-02-01T10:00:00Z'),
    ...overrides,
  };
}

describe('RatingsRepository', () => {
  describe('upsertRating', () => {
    it('upserts on the (itemId, deviceId) key', async () => {
      const ctx = setup();
      const itemId = randomUUID();
      const created = storedRating({ itemId });
      ctx.rating.upsert.mockResolvedValue(created);

      const result = await ctx.repository.upsertRating({
        itemId,
        deviceId: 'device-1',
        stars: 4,
        comment: 'خوب بود',
      });

      expect(result).toBe(created);
      expect(ctx.rating.upsert).toHaveBeenCalledWith({
        where: { itemId_deviceId: { itemId, deviceId: 'device-1' } },
        update: { stars: 4, comment: 'خوب بود' },
        create: {
          itemId,
          deviceId: 'device-1',
          stars: 4,
          comment: 'خوب بود',
          visible: true,
        },
      });
    });

    it('never re-shows a hidden rating on a repeat submit', async () => {
      const ctx = setup();
      ctx.rating.upsert.mockResolvedValue(storedRating());
      const itemId = randomUUID();

      await ctx.repository.upsertRating({
        itemId,
        deviceId: 'device-1',
        stars: 1,
        comment: '',
      });

      const args = (
        ctx.rating.upsert.mock.calls[0] as unknown as unknown[]
      )[0] as {
        update: Record<string, unknown>;
      };
      // Moderation survives a resubmit: only the customer's own fields move.
      expect(args.update).not.toHaveProperty('visible');
    });
  });

  describe('findVisibleByItem', () => {
    it('reads visible ratings oldest first', async () => {
      const ctx = setup();
      const itemId = randomUUID();
      const rows = [storedRating({ itemId })];
      ctx.rating.findMany.mockResolvedValue(rows);

      const result = await ctx.repository.findVisibleByItem(itemId);

      expect(ctx.rating.findMany).toHaveBeenCalledWith({
        where: { itemId, visible: true },
        orderBy: { createdAt: 'asc' },
      });
      expect(result).toBe(rows);
    });

    it('returns an empty list for a malformed id without querying', async () => {
      const ctx = setup();

      const result = await ctx.repository.findVisibleByItem('not-a-uuid');

      expect(result).toEqual([]);
      expect(ctx.rating.findMany).not.toHaveBeenCalled();
    });
  });

  describe('findVisibleByItems', () => {
    it('reads the visible ratings of several items oldest first', async () => {
      const ctx = setup();
      const itemIds = [randomUUID(), randomUUID()];
      const rows = [
        storedRating({ itemId: itemIds[0] }),
        storedRating({ itemId: itemIds[1] }),
      ];
      ctx.rating.findMany.mockResolvedValue(rows);

      const result = await ctx.repository.findVisibleByItems(itemIds);

      expect(ctx.rating.findMany).toHaveBeenCalledWith({
        where: { itemId: { in: itemIds }, visible: true },
        orderBy: { createdAt: 'asc' },
      });
      expect(result).toBe(rows);
    });

    it('dedupes ids so a repeated item costs one entry in the IN list', async () => {
      const ctx = setup();
      const itemId = randomUUID();

      await ctx.repository.findVisibleByItems([itemId, itemId]);

      expect(ctx.rating.findMany).toHaveBeenCalledWith({
        where: { itemId: { in: [itemId] }, visible: true },
        orderBy: { createdAt: 'asc' },
      });
    });

    it('returns an empty list for an empty item set without querying', async () => {
      const ctx = setup();

      const result = await ctx.repository.findVisibleByItems([]);

      expect(result).toEqual([]);
      expect(ctx.rating.findMany).not.toHaveBeenCalled();
    });

    it('returns an empty list for a malformed id without querying', async () => {
      const ctx = setup();

      const result = await ctx.repository.findVisibleByItems(['not-a-uuid']);

      expect(result).toEqual([]);
      expect(ctx.rating.findMany).not.toHaveBeenCalled();
    });
  });

  describe('findAllByItem', () => {
    it('reads every rating including hidden ones, oldest first', async () => {
      const ctx = setup();
      const itemId = randomUUID();

      await ctx.repository.findAllByItem(itemId);

      expect(ctx.rating.findMany).toHaveBeenCalledWith({
        where: { itemId },
        orderBy: { createdAt: 'asc' },
      });
    });

    it('returns an empty list for a malformed id without querying', async () => {
      const ctx = setup();

      const result = await ctx.repository.findAllByItem('not-a-uuid');

      expect(result).toEqual([]);
      expect(ctx.rating.findMany).not.toHaveBeenCalled();
    });
  });

  describe('setVisibility', () => {
    it('moves only visible, scoped by the item owner chain', async () => {
      const ctx = setup();
      const id = randomUUID();
      const row = storedRating({ id, visible: false });
      ctx.rating.findUnique.mockResolvedValue(row);

      const result = await ctx.repository.setVisibility(ownerId, id, false);

      expect(ctx.rating.updateMany).toHaveBeenCalledWith({
        where: { id, item: { category: { menu: { userId: ownerId } } } },
        data: { visible: false },
      });
      expect(ctx.rating.findUnique).toHaveBeenCalledWith({ where: { id } });
      expect(result).toBe(row);
    });

    it('reports a foreign rating as absent and reads nothing back', async () => {
      const ctx = setup();
      ctx.rating.updateMany.mockResolvedValue({ count: 0 });

      const result = await ctx.repository.setVisibility(
        randomUUID(),
        randomUUID(),
        false,
      );

      expect(result).toBeNull();
      expect(ctx.rating.findUnique).not.toHaveBeenCalled();
    });

    it('returns null for a malformed id without writing', async () => {
      const ctx = setup();

      const result = await ctx.repository.setVisibility(
        ownerId,
        'not-a-uuid',
        false,
      );

      expect(result).toBeNull();
      expect(ctx.rating.updateMany).not.toHaveBeenCalled();
    });
  });
});
