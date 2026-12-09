import { Injectable, NotFoundException } from '@nestjs/common';
import { ItemRepository } from '../../menu/services/item.repository';
import { CreateRatingDto } from '../dto/create-rating.dto';
import { UpdateRatingDto } from '../dto/update-rating.dto';
import { RatingsRepository } from './ratings.repository';

/**
 * Rating as the customer sees it after submit. The device fingerprint and
 * the moderation flag never reach the wire.
 */
export interface RatingResponse {
  id: string;
  itemId: string;
  stars: number;
  comment: string;
  createdAt: unknown;
}

/** Public aggregate: visible-only mean, count and review texts. */
export interface RatingsAggregateResponse {
  itemId: string;
  average: number;
  count: number;
  items: Array<{ stars: number; comment: string; createdAt: unknown }>;
}

/** One rating as the owner sees it: the moderation flag is echoed back. */
export interface OwnerRatingEntry {
  id: string;
  stars: number;
  comment: string;
  createdAt: unknown;
  visible: boolean;
}

/**
 * Owner aggregate (#177): the mean/count stay visible-only so they match the
 * public storefront, but every row is listed with its `id` and `visible`
 * flag so a hidden review can be found and re-shown.
 */
export interface OwnerRatingsAggregateResponse {
  itemId: string;
  average: number;
  count: number;
  items: OwnerRatingEntry[];
}

/** Rating as the owner sees it: the moderation flag is echoed back. */
export interface OwnerRatingResponse extends RatingResponse {
  visible: boolean;
}

/** A stored rating, as far as the response mappers read it. */
interface StoredRating {
  id: string;
  itemId: string;
  stars: number;
  comment: string;
  visible: boolean;
  createdAt: Date;
}

/** One visible rating as the reports overview reads it across many items. */
export interface VisibleRatingEntry {
  itemId: string;
  stars: number;
  comment: string;
  createdAt: Date;
}

/** Mean of the given stars, rounded to 1 decimal; 0 when there are none. */
function averageOf(ratings: StoredRating[]): number {
  const count = ratings.length;
  if (count === 0) return 0;
  const total = ratings.reduce((sum, rating) => sum + rating.stars, 0);
  return Math.round((total / count) * 10) / 10;
}

@Injectable()
export class RatingsService {
  constructor(
    private readonly ratingsRepo: RatingsRepository,
    private readonly itemRepo: ItemRepository,
  ) {}

  // ------------------------------------------------------------ public flow

  async createRating(dto: CreateRatingDto): Promise<RatingResponse> {
    const item = await this.itemRepo.findItemById(dto.itemId);
    if (!item) {
      throw new NotFoundException('menu.item_not_found');
    }
    // One row per (itemId, deviceId): a repeat submit overwrites stars and
    // comment, so creation time stays the first-submit time.
    const rating = await this.ratingsRepo.upsertRating({
      itemId: item.id,
      deviceId: dto.deviceId,
      stars: dto.stars,
      comment: dto.comment ?? '',
    });
    return this.toResponse(rating, dto.itemId);
  }

  async listRatings(itemId: string): Promise<RatingsAggregateResponse> {
    const item = await this.itemRepo.findItemById(itemId);
    if (!item) {
      throw new NotFoundException('menu.item_not_found');
    }
    const ratings = await this.ratingsRepo.findVisibleByItem(item.id);
    return {
      itemId,
      average: averageOf(ratings),
      count: ratings.length,
      items: ratings.map((rating) => ({
        stars: rating.stars,
        comment: rating.comment ?? '',
        createdAt: rating.createdAt,
      })),
    };
  }

  // ------------------------------------------------------------ owner flow

  /**
   * Visible ratings for a set of items the CALLER already proved are its own,
   * in one read (the reports overview's `ratingsSummary`).
   *
   * No item lookup and no 404: an unknown id simply contributes no rows. The
   * ownership boundary is the caller's item set — the same owner menu scan
   * that builds the per-item `ratings` section.
   */
  async listVisibleForItems(
    itemIds: readonly string[],
  ): Promise<VisibleRatingEntry[]> {
    const ratings = await this.ratingsRepo.findVisibleByItems(itemIds);
    return ratings.map((rating) => ({
      itemId: rating.itemId,
      stars: rating.stars,
      comment: rating.comment ?? '',
      createdAt: rating.createdAt,
    }));
  }

  /**
   * Owner view of one item's ratings (#177). Unknown items report as absent
   * with the menu key; a foreign item reports as `null` — never as forbidden
   * — so the controller can fall back to the public aggregate. The mean and
   * count stay visible-only (they match the storefront); the rows carry `id`
   * and `visible` so hidden reviews stay reversible.
   */
  async listOwnerRatings(
    ownerId: string,
    itemId: string,
  ): Promise<OwnerRatingsAggregateResponse | null> {
    const item = await this.itemRepo.findItemById(itemId);
    if (!item) {
      throw new NotFoundException('menu.item_not_found');
    }
    const owned = await this.itemRepo.findOwnedItemById(ownerId, item.id);
    if (!owned) {
      return null;
    }
    const ratings = await this.ratingsRepo.findAllByItem(item.id);
    const visible = ratings.filter((rating) => rating.visible);
    return {
      itemId,
      average: averageOf(visible),
      count: visible.length,
      items: ratings.map((rating) => ({
        id: rating.id,
        stars: rating.stars,
        comment: rating.comment ?? '',
        createdAt: rating.createdAt,
        visible: rating.visible,
      })),
    };
  }

  async updateRating(
    ownerId: string,
    dto: UpdateRatingDto,
  ): Promise<OwnerRatingResponse> {
    // Ownership comes from the rated item (item -> category -> menu owner) and
    // is part of the write: a foreign id matches nothing and reports as
    // absent, never as forbidden.
    const rating = await this.ratingsRepo.setVisibility(
      ownerId,
      dto.id,
      dto.visible,
    );
    if (!rating) {
      throw new NotFoundException('rating.rating_not_found');
    }
    // Stars/comment are customer-written and immutable here — only the
    // moderation flag moves.
    return {
      ...this.toResponse(rating, rating.itemId),
      visible: rating.visible,
    };
  }

  private toResponse(rating: StoredRating, itemId: string): RatingResponse {
    return {
      id: rating.id,
      itemId,
      stars: rating.stars,
      comment: rating.comment ?? '',
      createdAt: rating.createdAt,
    };
  }
}
