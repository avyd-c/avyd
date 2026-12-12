import {
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CACHE_MANAGER, Cache } from '@nestjs/cache-manager';
import { ItemRepository } from '../../menu/services/item.repository';
import { CreateRatingDto } from '../dto/create-rating.dto';
import { UpdateRatingDto } from '../dto/update-rating.dto';
import { RatingPageQuery, RatingsRepository } from './ratings.repository';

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

/** Public aggregate: visible-only mean, count and one bounded page of texts. */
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
 * public storefront, but the listed rows carry `id` and `visible` so a hidden
 * review can be found and re-shown. Only `items` is paged.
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

/**
 * Ten rating writes per IP and item per day. The counter lives only in Redis
 * (`rating:create:<ip>:<itemId>`) and the IP is never persisted.
 */
export const RATING_DAILY_CAP = 10;

/** One day in milliseconds: the counter's TTL. */
export const RATING_DAILY_TTL_MS = 24 * 60 * 60 * 1000;

const writeCountKey = (ip: string, itemId: string) =>
  `rating:create:${ip}:${itemId}`;

/** The slice of the Redis client an atomic INCR + PEXPIRE needs (ioredis-compatible). */
interface RedisCounterClient {
  eval(
    script: string,
    numberOfKeys: number,
    ...args: (string | number)[]
  ): Promise<unknown>;
}

/**
 * One atomic round trip: increment, and set the TTL only on the first write so
 * the window is a fixed day from the first request, never a sliding one.
 */
const WRITE_BUDGET_SCRIPT = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
return current
`;

/** Mean rounded to 1 decimal; 0 when there are no rows. */
function roundAverage(average: number): number {
  return Math.round(average * 10) / 10;
}

@Injectable()
export class RatingsService {
  constructor(
    private readonly ratingsRepo: RatingsRepository,
    private readonly itemRepo: ItemRepository,
    @Inject(CACHE_MANAGER) private readonly cache: Cache,
  ) {}

  // ------------------------------------------------------------ public flow

  /**
   * `ip` comes from `req.ip` (trustProxy resolves it behind Nginx) and only
   * keys the daily counter. `deviceId` stays client-supplied by design: the
   * counter bounds the abuse and owner moderation stays the content defense.
   */
  async createRating(
    dto: CreateRatingDto,
    ip: string,
  ): Promise<RatingResponse> {
    const item = await this.itemRepo.findItemById(dto.itemId);
    if (!item) {
      throw new NotFoundException('menu.item_not_found');
    }
    await this.consumeWriteBudget(ip, item.id);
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

  /**
   * One write per request against the IP+item daily budget. Checked after the
   * item exists so a bad id neither consumes budget nor can be used to lock
   * out a real item.
   */
  private async consumeWriteBudget(ip: string, itemId: string): Promise<void> {
    const key = writeCountKey(ip, itemId);
    // The Keyv store keeps its raw client inside `cache.stores` (same access
    // as `evalAtomic` in auth and the reminder claim). Lua makes the
    // increment atomic, so a parallel burst cannot all read the same value.
    const store = this.cache.stores?.[0]?.opts?.store as
      | { client?: RedisCounterClient }
      | undefined;
    const client = store?.client;
    if (client && typeof client.eval === 'function') {
      const used = Number(
        await client.eval(WRITE_BUDGET_SCRIPT, 1, key, RATING_DAILY_TTL_MS),
      );
      if (used > RATING_DAILY_CAP) {
        throw new HttpException(
          'rating.rate_limited',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      return;
    }
    // In-memory store (tests, no raw client): the plain read/write is the
    // only guard available, and it is bounded by the route throttle.
    const used = (await this.cache.get<number>(key)) ?? 0;
    if (used >= RATING_DAILY_CAP) {
      throw new HttpException(
        'rating.rate_limited',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    await this.cache.set(key, used + 1, RATING_DAILY_TTL_MS);
  }

  async listRatings(
    itemId: string,
    page?: RatingPageQuery,
  ): Promise<RatingsAggregateResponse> {
    const item = await this.itemRepo.findItemById(itemId);
    if (!item) {
      throw new NotFoundException('menu.item_not_found');
    }
    // Two reads: the aggregate covers ALL visible rows while the rows
    // themselves are one bounded page.
    const [stats, ratings] = await Promise.all([
      this.ratingsRepo.visibleStatsByItem(item.id),
      this.ratingsRepo.findVisiblePageByItem(item.id, page),
    ]);
    return {
      itemId,
      average: roundAverage(stats.average),
      count: stats.count,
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
   * count stay visible-only (they match the storefront); the paged rows carry
   * `id` and `visible` so hidden reviews stay reversible.
   */
  async listOwnerRatings(
    ownerId: string,
    itemId: string,
    page?: RatingPageQuery,
  ): Promise<OwnerRatingsAggregateResponse | null> {
    const item = await this.itemRepo.findItemById(itemId);
    if (!item) {
      throw new NotFoundException('menu.item_not_found');
    }
    const owned = await this.itemRepo.findOwnedItemById(ownerId, item.id);
    if (!owned) {
      return null;
    }
    const [stats, ratings] = await Promise.all([
      this.ratingsRepo.visibleStatsByItem(item.id),
      this.ratingsRepo.findAllPageByItem(item.id, page),
    ]);
    return {
      itemId,
      average: roundAverage(stats.average),
      count: stats.count,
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
