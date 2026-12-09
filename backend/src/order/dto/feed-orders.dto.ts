import { Type } from 'class-transformer';
import { IsDateString, IsInt, IsOptional, Max, Min } from 'class-validator';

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
