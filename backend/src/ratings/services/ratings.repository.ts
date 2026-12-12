import { Injectable } from '@nestjs/common';
import type { Rating } from '../../generated/prisma/client';
import { toUuidOrNull } from '../../common/utils/uuid';
import { PrismaService } from '../../prisma/prisma.service';

export interface UpsertRatingInput {
  /** A menu item id already proven to exist and belong to a stored row. */
  itemId: string;
  deviceId: string;
  stars: number;
  comment: string;
}

/** Paging input for the rating lists; `PaginationQueryDto` owns the wire names. */
export interface RatingPageQuery {
  pageNumber?: number;
  pageSize?: number;
}

/** Visible-only aggregate over every row of one item, never just one page. */
export interface RatingStats {
  /** Mean stars, 0 when nothing is visible. */
  average: number;
  count: number;
}

/**
 * Hard ceiling on any rating list read. The DTO already caps `limit` at 100,
 * so this is the last line of defence for a caller that bypasses it.
 */
export const RATINGS_MAX_PAGE_SIZE = 100;

/** Page size when a caller omits paging; mirrors `PaginationQueryDto`. */
export const RATINGS_DEFAULT_PAGE_SIZE = 20;

/** A positive integer or the fallback; NaN/Infinity/0 must never reach Prisma. */
function positiveInt(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 1
    ? Math.trunc(value)
    : fallback;
}

/** Skip/take for one page, with the hard take cap applied. */
function toPage(query?: RatingPageQuery): { skip: number; take: number } {
  const pageNumber = positiveInt(query?.pageNumber, 1);
  const take = Math.min(
    RATINGS_MAX_PAGE_SIZE,
    positiveInt(query?.pageSize, RATINGS_DEFAULT_PAGE_SIZE),
  );
  return { skip: (pageNumber - 1) * take, take };
}

/**
 * Pure Prisma access for rating rows — throws no HTTP exceptions.
 *
 * The unique key is `(itemId, deviceId)`, so a repeat submit from the same
 * device is an upsert that overwrites `stars`/`comment` and keeps the original
 * creation time. Moderation is scoped by the item's owner chain, never by a
 * bare id.
 */
@Injectable()
export class RatingsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * One rating per (itemId, deviceId).
   *
   * The caller has already read the item, so `itemId` is a stored UUID; the
   * update deliberately leaves `visible` alone, or a customer could re-show a
   * review the owner had hidden by simply submitting it again.
   */
  async upsertRating(input: UpsertRatingInput): Promise<Rating> {
    return this.prisma.rating.upsert({
      where: {
        itemId_deviceId: { itemId: input.itemId, deviceId: input.deviceId },
      },
      update: {
        stars: input.stars,
        comment: input.comment,
      },
      create: {
        itemId: input.itemId,
        deviceId: input.deviceId,
        stars: input.stars,
        comment: input.comment,
        visible: true,
      },
    });
  }

  /**
   * Visible-only mean and count over EVERY row of the item.
   *
   * Deliberately separate from the paged read: the aggregate must describe the
   * whole visible set even when `items` on the wire is one page.
   */
  async visibleStatsByItem(itemId: string): Promise<RatingStats> {
    const id = toUuidOrNull(itemId);
    if (!id) return { average: 0, count: 0 };
    const stats = await this.prisma.rating.aggregate({
      where: { itemId: id, visible: true },
      _avg: { stars: true },
      _count: true,
    });
    return { average: stats._avg.stars ?? 0, count: stats._count };
  }

  /** The public aggregate reads one bounded page of visible rows, oldest first. */
  async findVisiblePageByItem(
    itemId: string,
    query?: RatingPageQuery,
  ): Promise<Rating[]> {
    const id = toUuidOrNull(itemId);
    if (!id) return [];
    const { skip, take } = toPage(query);
    return this.prisma.rating.findMany({
      where: { itemId: id, visible: true },
      // `id` breaks createdAt ties so rows never duplicate or vanish between pages.
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      skip,
      take,
    });
  }

  /**
   * One bounded page of every rating of an item, hidden ones included, oldest
   * first. Only ever read after an ownership check (#177).
   */
  async findAllPageByItem(
    itemId: string,
    query?: RatingPageQuery,
  ): Promise<Rating[]> {
    const id = toUuidOrNull(itemId);
    if (!id) return [];
    const { skip, take } = toPage(query);
    return this.prisma.rating.findMany({
      where: { itemId: id },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      skip,
      take,
    });
  }

  /**
   * Visible ratings of several items in ONE read, oldest first.
   *
   * The reports overview owns this path: its item set comes from the owner's
   * own menu trees, so it must never fan out into one query per item. Malformed
   * ids are dropped and the `IN` list is deduped before PostgreSQL sees it.
   */
  async findVisibleByItems(itemIds: readonly string[]): Promise<Rating[]> {
    const ids = [
      ...new Set(
        itemIds
          .map((id) => toUuidOrNull(id))
          .filter((id): id is string => id !== null),
      ),
    ];
    if (ids.length === 0) return [];
    return this.prisma.rating.findMany({
      where: { itemId: { in: ids }, visible: true },
      orderBy: { createdAt: 'asc' },
    });
  }

  /**
   * Owner moderation: move `visible` only, on a rating whose item belongs to
   * this owner. The owner chain (Item → Category → Menu → User) is part of the
   * `where`, so a foreign rating matches nothing and reads as absent; stars and
   * comment are customer-written and never touched here.
   */
  async setVisibility(
    ownerId: string,
    id: string,
    visible: boolean,
  ): Promise<Rating | null> {
    const ratingId = toUuidOrNull(id);
    const uid = toUuidOrNull(ownerId);
    if (!ratingId || !uid) return null;

    const updated = await this.prisma.rating.updateMany({
      where: {
        id: ratingId,
        item: { category: { menu: { userId: uid } } },
      },
      data: { visible },
    });
    if (updated.count === 0) return null;

    return this.prisma.rating.findUnique({ where: { id: ratingId } });
  }
}
