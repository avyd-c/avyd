import { Type } from 'class-transformer';
import {
  IsDateString,
  IsInt,
  IsOptional,
  IsUUID,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';

/**
 * Delta-poll input for the live owner feed.
 *
 * Deliberately NOT `PaginationQueryDto`: a poll carries a *cursor*, not a page
 * number. Paging by offset on a board that mutates between requests skips or
 * repeats rows exactly when there is news, so the cursor moves forward and the
 * client walks the delta with it.
 *
 * `since` is inclusive (`updatedAt >= since`) and the bound belongs here, not
 * in the controller: a client that echoes the previous `serverTime` must never
 * be able to widen the read past one bounded page.
 *
 * A change set larger than `limit` is read as a *walk*: the first page is
 * bounded below by `since`, and every later page continues strictly below the
 * last served row with the `cursorUpdatedAt`/`cursorId` pair echoed from the
 * previous response's `nextCursorUpdatedAt`/`nextCursorId`. Ordering is
 * `updatedAt DESC, id DESC`, so the pair is a keyset that cannot skip a row
 * sharing a millisecond with its neighbour. Both cursor fields are sent
 * together or not at all; the pair is opaque to clients (echo it verbatim).
 */
export const FEED_DEFAULT_LIMIT = 20;

export class FeedOrdersDto {
  /**
   * ISO 8601 lower bound on `updatedAt`, taken from the previous response's
   * `serverTime`. Absent = the very first poll, which returns the newest rows
   * rather than the owner's whole order history.
   */
  @IsOptional()
  @IsDateString()
  since?: string;

  /**
   * Keyset continuation cursor: the `updatedAt` of the last row of the
   * previous page. Must be sent together with `cursorId`.
   */
  @ValidateIf(
    (query: FeedOrdersDto) =>
      query.cursorUpdatedAt !== undefined || query.cursorId !== undefined,
  )
  @IsDateString()
  cursorUpdatedAt?: string;

  /**
   * Keyset continuation cursor: the `id` of the last row of the previous page.
   * Must be sent together with `cursorUpdatedAt`.
   */
  @ValidateIf(
    (query: FeedOrdersDto) =>
      query.cursorId !== undefined || query.cursorUpdatedAt !== undefined,
  )
  @IsUUID('all')
  cursorId?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  @Type(() => Number)
  limit?: number;

  /** Defaults the service would otherwise repeat at every call site. */
  get feedLimit(): number {
    return this.limit ?? FEED_DEFAULT_LIMIT;
  }
}
