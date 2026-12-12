import {
  ForbiddenException,
  HttpException,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import {
  RATING_DAILY_CAP,
  RATING_DAILY_TTL_MS,
  RatingsService,
} from './ratings.service';

const ownerId = randomUUID();
const otherOwnerId = randomUUID();
const ip = '203.0.113.7';

function setup() {
  const ratingsRepository = {
    upsertRating: jest.fn(),
    findVisibleByItems: jest.fn(),
    findVisiblePageByItem: jest.fn(),
    findAllPageByItem: jest.fn(),
    visibleStatsByItem: jest.fn(),
    setVisibility: jest.fn(),
  };
  const itemRepository = {
    findItemById: jest.fn(),
    findOwnedItemById: jest.fn(),
  };
  const cache = { get: jest.fn(), set: jest.fn() };
  cache.get.mockResolvedValue(undefined);
  cache.set.mockResolvedValue(undefined);
  const service = new RatingsService(
    ratingsRepository as never,
    itemRepository as never,
    cache as never,
  );
  return { service, ratingsRepository, itemRepository, cache };
}

function menuItem(id: string = randomUUID()) {
  return { id, name: 'قرمه‌سبزی' };
}

/** A stored rating row, shaped like the Prisma result. */
function ratingRow(overrides: Record<string, unknown> = {}) {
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

function createDto(overrides: Record<string, unknown> = {}): {
  itemId: string;
  deviceId: string;
  stars: number;
  comment?: string;
} {
  return {
    itemId: randomUUID(),
    deviceId: 'device-1',
    stars: 5,
    comment: 'عالی بود',
    ...overrides,
  };
}

describe('RatingsService', () => {
  describe('createRating', () => {
    it('stores a first-time rating and echoes it with the saved message shape', async () => {
      const ctx = setup();
      const dto = createDto();
      const item = menuItem(dto.itemId);
      ctx.itemRepository.findItemById.mockResolvedValue(item);
      const row = ratingRow({ itemId: dto.itemId, stars: dto.stars });
      ctx.ratingsRepository.upsertRating.mockResolvedValue(row);

      const result = await ctx.service.createRating(dto as never, ip);

      expect(ctx.itemRepository.findItemById).toHaveBeenCalledWith(dto.itemId);
      // The first write opens the day's counter at one, keyed by IP and item.
      expect(ctx.cache.get).toHaveBeenCalledWith(
        `rating:create:${ip}:${item.id}`,
      );
      expect(ctx.cache.set).toHaveBeenCalledWith(
        `rating:create:${ip}:${item.id}`,
        1,
        RATING_DAILY_TTL_MS,
      );
      expect(ctx.ratingsRepository.upsertRating).toHaveBeenCalledWith({
        itemId: item.id,
        deviceId: dto.deviceId,
        stars: dto.stars,
        comment: dto.comment,
      });
      expect(result).toMatchObject({
        id: row.id,
        itemId: item.id,
        stars: 5,
        comment: 'عالی بود',
      });
      expect(result.createdAt).toBeInstanceOf(Date);
      // The device fingerprint never reaches the wire.
      expect(result).not.toHaveProperty('deviceId');
      expect(result).not.toHaveProperty('visible');
    });

    it('overwrites stars and comment on a repeat submit instead of creating a second row', async () => {
      const ctx = setup();
      const itemId = randomUUID();
      ctx.itemRepository.findItemById.mockResolvedValue(menuItem(itemId));
      ctx.cache.get.mockResolvedValue(3);
      const row = ratingRow({ itemId, stars: 2, comment: 'نظرم عوض شد' });
      ctx.ratingsRepository.upsertRating.mockResolvedValue(row);

      const result = await ctx.service.createRating(
        createDto({ itemId, stars: 2, comment: 'نظرم عوض شد' }) as never,
        ip,
      );

      // Exactly one write through the upsert path — never a second insert.
      expect(ctx.ratingsRepository.upsertRating).toHaveBeenCalledTimes(1);
      // An existing counter is advanced, not reset.
      expect(ctx.cache.set).toHaveBeenCalledWith(
        `rating:create:${ip}:${itemId}`,
        4,
        RATING_DAILY_TTL_MS,
      );
      expect(result).toMatchObject({ stars: 2, comment: 'نظرم عوض شد' });
    });

    it('stores an empty comment when none is given', async () => {
      const ctx = setup();
      const dto = createDto({ comment: undefined });
      delete (dto as Record<string, unknown>).comment;
      const item = menuItem(dto.itemId);
      ctx.itemRepository.findItemById.mockResolvedValue(item);
      ctx.ratingsRepository.upsertRating.mockResolvedValue(
        ratingRow({ itemId: item.id, comment: '' }),
      );

      const result = await ctx.service.createRating(dto as never, ip);

      expect(ctx.ratingsRepository.upsertRating).toHaveBeenCalledWith(
        expect.objectContaining({ comment: '' }),
      );
      expect(result.comment).toBe('');
    });

    it('rejects the write once the daily cap for this IP and item is reached', async () => {
      const ctx = setup();
      const item = menuItem();
      ctx.itemRepository.findItemById.mockResolvedValue(item);
      ctx.cache.get.mockResolvedValue(RATING_DAILY_CAP);

      const failure = ctx.service.createRating(
        createDto({ itemId: item.id }) as never,
        ip,
      );

      await expect(failure).rejects.toBeInstanceOf(HttpException);
      await expect(failure).rejects.toThrow('rating.rate_limited');
      // Over the cap: no counter write and no rating write.
      expect(ctx.cache.set).not.toHaveBeenCalled();
      expect(ctx.ratingsRepository.upsertRating).not.toHaveBeenCalled();
    });

    it('keys the budget per IP and item, so another item or IP keeps its own counter', async () => {
      const ctx = setup();
      const itemA = menuItem();
      const itemB = menuItem();
      ctx.itemRepository.findItemById.mockImplementation((id: string) =>
        Promise.resolve(id === itemA.id ? itemA : itemB),
      );
      ctx.ratingsRepository.upsertRating.mockResolvedValue(ratingRow());

      await ctx.service.createRating(
        createDto({ itemId: itemA.id }) as never,
        ip,
      );
      await ctx.service.createRating(
        createDto({ itemId: itemB.id }) as never,
        '198.51.100.9',
      );

      expect(ctx.cache.get).toHaveBeenNthCalledWith(
        1,
        `rating:create:${ip}:${itemA.id}`,
      );
      expect(ctx.cache.get).toHaveBeenNthCalledWith(
        2,
        `rating:create:198.51.100.9:${itemB.id}`,
      );
      expect(ctx.ratingsRepository.upsertRating).toHaveBeenCalledTimes(2);
    });

    it('rejects an unknown item with the menu key without reading or writing the counter', async () => {
      const ctx = setup();
      ctx.itemRepository.findItemById.mockResolvedValue(null);

      const failure = ctx.service.createRating(createDto() as never, ip);

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('menu.item_not_found');
      expect(ctx.cache.get).not.toHaveBeenCalled();
      expect(ctx.cache.set).not.toHaveBeenCalled();
      expect(ctx.ratingsRepository.upsertRating).not.toHaveBeenCalled();
    });
  });

  describe('listRatings', () => {
    it('aggregates every visible rating while paginating only the items', async () => {
      const ctx = setup();
      const item = menuItem();
      ctx.itemRepository.findItemById.mockResolvedValue(item);
      ctx.ratingsRepository.visibleStatsByItem.mockResolvedValue({
        average: 3.8,
        count: 42,
      });
      ctx.ratingsRepository.findVisiblePageByItem.mockResolvedValue([
        ratingRow({ stars: 5 }),
        ratingRow({ stars: 4 }),
      ]);
      const page = { pageNumber: 2, pageSize: 10 };

      const result = await ctx.service.listRatings(item.id, page);

      expect(ctx.itemRepository.findItemById).toHaveBeenCalledWith(item.id);
      expect(ctx.ratingsRepository.visibleStatsByItem).toHaveBeenCalledWith(
        item.id,
      );
      expect(ctx.ratingsRepository.findVisiblePageByItem).toHaveBeenCalledWith(
        item.id,
        page,
      );
      // The mean/count describe ALL visible rows, not the two-row page.
      expect(result.average).toBe(3.8);
      expect(result.count).toBe(42);
      expect(result.items).toHaveLength(2);
    });

    it('rounds the aggregate average to one decimal', async () => {
      const ctx = setup();
      const item = menuItem();
      ctx.itemRepository.findItemById.mockResolvedValue(item);
      // 14 / 3 = 4.666… -> 4.7.
      ctx.ratingsRepository.visibleStatsByItem.mockResolvedValue({
        average: 14 / 3,
        count: 3,
      });
      ctx.ratingsRepository.findVisiblePageByItem.mockResolvedValue([
        ratingRow({ stars: 5 }),
      ]);

      const result = await ctx.service.listRatings(item.id);

      expect(result.average).toBe(4.7);
      expect(result.count).toBe(3);
    });

    it('returns zero average and empty items when nothing is visible', async () => {
      const ctx = setup();
      const item = menuItem();
      ctx.itemRepository.findItemById.mockResolvedValue(item);
      ctx.ratingsRepository.visibleStatsByItem.mockResolvedValue({
        average: 0,
        count: 0,
      });
      ctx.ratingsRepository.findVisiblePageByItem.mockResolvedValue([]);

      const result = await ctx.service.listRatings(item.id);

      expect(result).toEqual({
        itemId: item.id,
        average: 0,
        count: 0,
        items: [],
      });
    });

    it('exposes only stars, comment and createdAt per item (no id, deviceId or visible flag)', async () => {
      const ctx = setup();
      const item = menuItem();
      ctx.itemRepository.findItemById.mockResolvedValue(item);
      ctx.ratingsRepository.visibleStatsByItem.mockResolvedValue({
        average: 5,
        count: 1,
      });
      ctx.ratingsRepository.findVisiblePageByItem.mockResolvedValue([
        ratingRow(),
      ]);

      const result = await ctx.service.listRatings(item.id);

      expect(Object.keys(result.items[0]).sort()).toEqual([
        'comment',
        'createdAt',
        'stars',
      ]);
      expect(result).not.toHaveProperty('deviceId');
    });

    it('rejects an unknown item with the menu key without reading ratings', async () => {
      const ctx = setup();
      ctx.itemRepository.findItemById.mockResolvedValue(null);

      const failure = ctx.service.listRatings(randomUUID());

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('menu.item_not_found');
      expect(ctx.ratingsRepository.visibleStatsByItem).not.toHaveBeenCalled();
      expect(
        ctx.ratingsRepository.findVisiblePageByItem,
      ).not.toHaveBeenCalled();
    });
  });

  describe('listOwnerRatings', () => {
    it('lists every row of one page with id and visible flag while averaging all visible rows', async () => {
      const ctx = setup();
      const item = menuItem();
      ctx.itemRepository.findItemById.mockResolvedValue(item);
      ctx.itemRepository.findOwnedItemById.mockResolvedValue(item);
      ctx.ratingsRepository.visibleStatsByItem.mockResolvedValue({
        average: 4.5,
        count: 2,
      });
      const hidden = ratingRow({ stars: 1, comment: 'بد بود', visible: false });
      ctx.ratingsRepository.findAllPageByItem.mockResolvedValue([
        ratingRow({ stars: 5, comment: 'عالی' }),
        ratingRow({ stars: 4, comment: 'خوب' }),
        hidden,
      ]);

      const result = await ctx.service.listOwnerRatings(ownerId, item.id);

      expect(ctx.itemRepository.findOwnedItemById).toHaveBeenCalledWith(
        ownerId,
        item.id,
      );
      expect(ctx.ratingsRepository.findAllPageByItem).toHaveBeenCalledWith(
        item.id,
        undefined,
      );
      expect(result?.itemId).toBe(item.id);
      // Mean/count cover every visible row, like the storefront.
      expect(result?.average).toBe(4.5);
      expect(result?.count).toBe(2);
      // The page lists rows with id and visible so a hidden one stays
      // reversible.
      expect(result?.items).toHaveLength(3);
      expect(result?.items[2]).toMatchObject({ visible: false });
      for (const entry of result?.items ?? []) {
        expect(entry.id).toBeDefined();
        expect(entry).not.toHaveProperty('deviceId');
      }
    });

    it('forwards the page query to the owner list read', async () => {
      const ctx = setup();
      const item = menuItem();
      ctx.itemRepository.findItemById.mockResolvedValue(item);
      ctx.itemRepository.findOwnedItemById.mockResolvedValue(item);
      ctx.ratingsRepository.visibleStatsByItem.mockResolvedValue({
        average: 0,
        count: 0,
      });
      ctx.ratingsRepository.findAllPageByItem.mockResolvedValue([]);
      const page = { pageNumber: 2, pageSize: 5 };

      await ctx.service.listOwnerRatings(ownerId, item.id, page);

      expect(ctx.ratingsRepository.findAllPageByItem).toHaveBeenCalledWith(
        item.id,
        page,
      );
    });

    it('returns zero average and empty items when nothing is rated', async () => {
      const ctx = setup();
      const item = menuItem();
      ctx.itemRepository.findItemById.mockResolvedValue(item);
      ctx.itemRepository.findOwnedItemById.mockResolvedValue(item);
      ctx.ratingsRepository.visibleStatsByItem.mockResolvedValue({
        average: 0,
        count: 0,
      });
      ctx.ratingsRepository.findAllPageByItem.mockResolvedValue([]);

      const result = await ctx.service.listOwnerRatings(ownerId, item.id);

      expect(result).toEqual({
        itemId: item.id,
        average: 0,
        count: 0,
        items: [],
      });
    });

    it('rejects an unknown item with the menu key without reading ratings', async () => {
      const ctx = setup();
      ctx.itemRepository.findItemById.mockResolvedValue(null);

      const failure = ctx.service.listOwnerRatings(ownerId, randomUUID());

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('menu.item_not_found');
      expect(ctx.itemRepository.findOwnedItemById).not.toHaveBeenCalled();
      expect(ctx.ratingsRepository.findAllPageByItem).not.toHaveBeenCalled();
    });

    it('reports a foreign item as null without reading its ratings', async () => {
      const ctx = setup();
      const item = menuItem();
      ctx.itemRepository.findItemById.mockResolvedValue(item);
      ctx.itemRepository.findOwnedItemById.mockResolvedValue(null);

      const result = await ctx.service.listOwnerRatings(otherOwnerId, item.id);

      expect(result).toBeNull();
      expect(ctx.ratingsRepository.findAllPageByItem).not.toHaveBeenCalled();
      expect(ctx.ratingsRepository.visibleStatsByItem).not.toHaveBeenCalled();
    });
  });

  describe('listVisibleForItems', () => {
    it('returns the visible ratings of the given items without an item lookup', async () => {
      const ctx = setup();
      const itemId = randomUUID();
      const rows = [
        ratingRow({ itemId, stars: 5, comment: 'عالی' }),
        ratingRow({ itemId, stars: 3, comment: '' }),
      ];
      ctx.ratingsRepository.findVisibleByItems.mockResolvedValue(rows);

      const result = await ctx.service.listVisibleForItems([itemId]);

      expect(ctx.ratingsRepository.findVisibleByItems).toHaveBeenCalledWith([
        itemId,
      ]);
      // The caller already proved the items are its own; no second lookup.
      expect(ctx.itemRepository.findItemById).not.toHaveBeenCalled();
      expect(result).toEqual([
        {
          itemId,
          stars: 5,
          comment: 'عالی',
          createdAt: rows[0].createdAt,
        },
        { itemId, stars: 3, comment: '', createdAt: rows[1].createdAt },
      ]);
    });

    it('returns an empty list when nothing is visible', async () => {
      const ctx = setup();
      ctx.ratingsRepository.findVisibleByItems.mockResolvedValue([]);

      const result = await ctx.service.listVisibleForItems([randomUUID()]);

      expect(result).toEqual([]);
    });

    it('never exposes the device or moderation columns', async () => {
      const ctx = setup();
      const rows = [ratingRow()];
      ctx.ratingsRepository.findVisibleByItems.mockResolvedValue(rows);

      const result = await ctx.service.listVisibleForItems([rows[0].itemId]);

      expect(Object.keys(result[0]).sort()).toEqual([
        'comment',
        'createdAt',
        'itemId',
        'stars',
      ]);
    });
  });

  describe('updateRating', () => {
    it('hides an owned rating and echoes the new flag', async () => {
      const ctx = setup();
      const row = ratingRow({ visible: false });
      ctx.ratingsRepository.setVisibility.mockResolvedValue(row);

      const result = await ctx.service.updateRating(ownerId, {
        id: row.id,
        visible: false,
      } as never);

      // Ownership is part of the write, not a read followed by a check.
      expect(ctx.ratingsRepository.setVisibility).toHaveBeenCalledWith(
        ownerId,
        row.id,
        false,
      );
      expect(result).toMatchObject({
        id: row.id,
        stars: 5,
        comment: 'عالی بود',
        visible: false,
      });
      expect(result.createdAt).toBeInstanceOf(Date);
      expect(result).not.toHaveProperty('deviceId');
    });

    it('re-shows a hidden rating', async () => {
      const ctx = setup();
      const row = ratingRow({ visible: true });
      ctx.ratingsRepository.setVisibility.mockResolvedValue(row);

      const result = await ctx.service.updateRating(ownerId, {
        id: row.id,
        visible: true,
      } as never);

      expect(result.visible).toBe(true);
    });

    it('reports a missing rating as not-found without writing', async () => {
      const ctx = setup();
      ctx.ratingsRepository.setVisibility.mockResolvedValue(null);

      const failure = ctx.service.updateRating(ownerId, {
        id: randomUUID(),
        visible: false,
      } as never);

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('rating.rating_not_found');
    });

    it('reports a foreign rating as absent, never as forbidden', async () => {
      const ctx = setup();
      ctx.ratingsRepository.setVisibility.mockResolvedValue(null);

      const failure = ctx.service.updateRating(otherOwnerId, {
        id: randomUUID(),
        visible: false,
      } as never);

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('rating.rating_not_found');
      await expect(failure).rejects.not.toBeInstanceOf(ForbiddenException);
    });
  });
});
