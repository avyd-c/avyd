import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsString,
  IsUUID,
  IsOptional,
  Max,
  Min,
} from 'class-validator';

/**
 * Why one item was recommended — the only three codes the wire ever carries.
 *
 * No TypeScript `enum`: a const array + derived union, shared by the response
 * shape here (`RecommendationReason`) and the service's rule table. `morning_combo`
 * is a breakfast pairing (cappuccino + croissant style items), `evening_drink` is
 * an herbal drink, `history_repeat` replays the device's own history.
 */
export const RECOMMENDATION_REASONS = [
  'morning_combo',
  'evening_drink',
  'history_repeat',
] as const;
export type RecommendationReason = (typeof RECOMMENDATION_REASONS)[number];

/**
 * Cap on device-side history ids per request.
 *
 * The history is a courtesy hint from an anonymous device, not a page: it is
 * bounded so one request cannot force the rule table to scan an unbounded id
 * list. The bound belongs here, never in the controller.
 */
export const RECOMMENDATIONS_HISTORY_MAX_ITEMS = 20;

/**
 * Normalises a repeated query key into a string array.
 *
 * `?history=a&history=b` already arrives as an array, but a single
 * `?history=a` arrives as a bare string and some clients send one
 * comma-joined value (`?history=a,b`). Absent stays absent so `@IsOptional()`
 * still passes; empty fragments are dropped.
 */
function toStringArray(value: unknown): unknown {
  if (value === undefined || value === null) return value;
  const list: unknown[] = Array.isArray(value) ? value : [value];
  const parts: unknown[] = list.flatMap((entry: unknown) =>
    typeof entry === 'string' ? entry.split(',') : [entry],
  );
  return parts
    .map((part: unknown) => (typeof part === 'string' ? part.trim() : part))
    .filter((part: unknown) => part !== '');
}

/**
 * `GET /recommendations` query — rule-based item recommendations (slice 1).
 *
 * Public storefront input: no login, the device only volunteers its local hour,
 * the ids it has already seen, and how long it lingered. Every field is
 * optional — an empty query is a 200 with an empty list, never a 500.
 */
export class GetRecommendationsDto {
  /**
   * Local hour of day the device reports, **0-23**. Absent means the
   * time-of-day rules do not fire and only `history_repeat` can match.
   */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(23)
  @Type(() => Number)
  hour?: number;

  /**
   * Menu item ids the device has already seen, newest-last. Anonymous: no
   * account is read or required, a repeat of one of these ids recommends it
   * back with `history_repeat`.
   */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(RECOMMENDATIONS_HISTORY_MAX_ITEMS)
  @IsUUID('all', { each: true })
  @Transform(({ value }: { value: unknown }) => toStringArray(value))
  history?: string[];

  /** Seconds the device lingered on the menu. Informational, never required. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Type(() => Number)
  dwellSeconds?: number;

  /** Menu (tenant) scope: only items of this menu are considered. */
  @IsOptional()
  @IsUUID()
  menuId?: string;

  /** Menu slug scope; used when `menuId` is not supplied. */
  @IsOptional()
  @IsString()
  slug?: string;
}

/**
 * One recommended item on the wire.
 *
 * `itemId` is the menu item to render; `reason` is one of
 * `RECOMMENDATION_REASONS` and decides the client copy. The service builds
 * this from its rule table — it never echoes back ids the catalog does not
 * contain.
 */
export interface RecommendationItem {
  itemId: string;
  reason: RecommendationReason;
}

/**
 * `GET /recommendations` response data — the controller returns it via
 * `results.message(data, 'recommendations.recommendations_fetched')` and the
 * global `ResponseInterceptor` wraps it into
 * `{ success, data, message, statusCode }`.
 */
export interface RecommendationsResponse {
  items: RecommendationItem[];
}
