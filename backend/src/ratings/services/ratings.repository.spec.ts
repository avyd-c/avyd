import { randomUUID } from 'crypto';
import {
  RATINGS_DEFAULT_PAGE_SIZE,
  RATINGS_MAX_PAGE_SIZE,
  RatingsRepository,
} from './ratings.repository';

const ownerId = randomUUID();

function setup() {
  const rating = {
    upsert: jest.fn(),
    findMany: jest.fn(),
    findUnique: jest.fn(),
    updateMany: jest.fn(),
    aggregate: jest.fn(),
  };
  const prisma = { rating };
  rating.findMany.mockResolvedValue([]);
  rating.findUnique.mockResolvedValue(null);
  rating.updateMany.mockResolvedValue({ count: 1 });
  rating.aggregate.mockResolvedValue({ _avg: { stars: null }, _count: 0 });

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

  describe('visibleStatsByItem', () => {
    it('aggregates every visible row of the item, not just one page', async () => {
      const ctx = setup();
      const itemId = randomUUID();
      ctx.rating.aggregate.mockResolvedValue({
        _avg: { stars: 4.25 },
        _count: 42,
      });

      const result = await ctx.repository.visibleStatsByItem(itemId);

      // The aggregate query has no skip/take: count and mean cover ALL rows.
      expect(ctx.rating.aggregate).toHaveBeenCalledWith({
        where: { itemId, visible: true },
        _avg: { stars: true },
        _count: true,
      });
      expect(result).toEqual({ average: 4.25, count: 42 });
    });

    it('reports a zero average when nothing is visible', async () => {
      const ctx = setup();

      const result = await ctx.repository.visibleStatsByItem(randomUUID());

      expect(result).toEqual({ average: 0, count: 0 });
    });

    it('returns zeros for a malformed id without querying', async () => {
      const ctx = setup();

      const result = await ctx.repository.visibleStatsByItem('not-a-uuid');

      expect(result).toEqual({ average: 0, count: 0 });
      expect(ctx.rating.aggregate).not.toHaveBeenCalled();
    });
  });

  describe('findVisiblePageByItem', () => {
    it('reads one page of visible ratings oldest first', async () => {
      const ctx = setup();
      const itemId = randomUUID();
      const rows = [storedRating({ itemId })];
      ctx.rating.findMany.mockResolvedValue(rows);

      const result = await ctx.repository.findVisiblePageByItem(itemId, {
        pageNumber: 3,
        pageSize: 50,
      });

      expect(ctx.rating.findMany).toHaveBeenCalledWith({
        where: { itemId, visible: true },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        skip: 100,
        take: 50,
      });
      expect(result).toBe(rows);
    });

    it('defaults to the first page of twenty when no paging is given', async () => {
      const ctx = setup();
      const itemId = randomUUID();

      await ctx.repository.findVisiblePageByItem(itemId);

      expect(ctx.rating.findMany).toHaveBeenCalledWith({
        where: { itemId, visible: true },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        skip: 0,
        take: RATINGS_DEFAULT_PAGE_SIZE,
      });
    });

    it('caps the take at the hard maximum even when a caller asks for more', async () => {
      const ctx = setup();
      const itemId = randomUUID();

      await ctx.repository.findVisiblePageByItem(itemId, {
        pageNumber: 2,
        pageSize: 5000,
      });

      expect(ctx.rating.findMany).toHaveBeenCalledWith({
        where: { itemId, visible: true },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        skip: RATINGS_MAX_PAGE_SIZE,
        take: RATINGS_MAX_PAGE_SIZE,
      });
    });

    it('falls back to the first page for a non-numeric page', async () => {
      const ctx = setup();
      const itemId = randomUUID();

      await ctx.repository.findVisiblePageByItem(itemId, {
        pageNumber: Number.NaN,
        pageSize: Number.NaN,
      });

      expect(ctx.rating.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ skip: 0, take: RATINGS_DEFAULT_PAGE_SIZE }),
      );
    });

    it('returns an empty list for a malformed id without querying', async () => {
      const ctx = setup();

      const result = await ctx.repository.findVisiblePageByItem('not-a-uuid');

      expect(result).toEqual([]);
      expect(ctx.rating.findMany).not.toHaveBeenCalled();
    });
  });

  describe('findAllPageByItem', () => {
    it('reads one page of every rating including hidden ones, oldest first', async () => {
      const ctx = setup();
      const itemId = randomUUID();
      const rows = [storedRating({ itemId, visible: false })];
      ctx.rating.findMany.mockResolvedValue(rows);

      const result = await ctx.repository.findAllPageByItem(itemId, {
        pageNumber: 2,
        pageSize: 10,
      });

      expect(ctx.rating.findMany).toHaveBeenCalledWith({
        where: { itemId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        skip: 10,
        take: 10,
      });
      expect(result).toBe(rows);
    });

    it('defaults to the first page of twenty when no paging is given', async () => {
      const ctx = setup();
      const itemId = randomUUID();

      await ctx.repository.findAllPageByItem(itemId);

      expect(ctx.rating.findMany).toHaveBeenCalledWith({
        where: { itemId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        skip: 0,
        take: RATINGS_DEFAULT_PAGE_SIZE,
      });
    });

    it('caps the take at the hard maximum even when a caller asks for more', async () => {
      const ctx = setup();

      await ctx.repository.findAllPageByItem(randomUUID(), { pageSize: 5000 });

      expect(ctx.rating.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ take: RATINGS_MAX_PAGE_SIZE }),
      );
    });

    it('returns an empty list for a malformed id without querying', async () => {
      const ctx = setup();

      const result = await ctx.repository.findAllPageByItem('not-a-uuid');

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
