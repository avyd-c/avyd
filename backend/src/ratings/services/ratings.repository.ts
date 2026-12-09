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

  /** The public aggregate reads visible rows only, oldest first. */
  async findVisibleByItem(itemId: string): Promise<Rating[]> {
    const id = toUuidOrNull(itemId);
    if (!id) return [];
    return this.prisma.rating.findMany({
      where: { itemId: id, visible: true },
      orderBy: { createdAt: 'asc' },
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
   * Every rating of an item, hidden ones included, oldest first. Only ever
   * read after an ownership check — the public path uses
   * `findVisibleByItem` instead (#177).
   */
  async findAllByItem(itemId: string): Promise<Rating[]> {
    const id = toUuidOrNull(itemId);
    if (!id) return [];
    return this.prisma.rating.findMany({
      where: { itemId: id },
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
