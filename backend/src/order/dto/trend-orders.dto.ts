import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

/** Window the owner dashboard asks for when it sends no `days` at all. */
export const TREND_DEFAULT_DAYS = 7;

/**
 * Window for the owner's sales trend.
 *
 * Deliberately NOT `PaginationQueryDto`: a chart is a bounded time series, not a
 * page. Paging it would mean the dashboard renders one page and calls that a
 * week, so the caller picks the window length instead.
 */
export class TrendOrdersDto {
  /**
   * Length of the window in **local calendar days, ending today**. Absent = 7.
   *
   * Capped at 30 because the series is bucketed in application memory: one read
   * spans the window plus the equal-length `previous` window, and the service
   * splits that into per-day buckets in JS. A wider window grows the heap the
   * buckets are built from, not just the query, so the cap belongs here rather
   * than in the controller.
   */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(30)
  @Type(() => Number)
  days?: number;

  /** Defaults the service would otherwise repeat at every call site. */
  get trendDays(): number {
    return this.days ?? TREND_DEFAULT_DAYS;
  }
}
