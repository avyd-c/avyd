/**
 * Wire types for `GET /recommendations/` (rule-based engine, slice 1 of #158).
 *
 * TYPES ONLY — no zod here. The query is built by the thunk from already-valid
 * device values (hour, capped history, elapsed dwell), never from a form, so
 * there is nothing to validate client-side. Key names mirror
 * `GetRecommendationsDto` verbatim: renaming one breaks the wire silently.
 */

/**
 * Why one item was recommended — the only three codes the wire ever carries.
 * Mirrors `RECOMMENDATION_REASONS` on the backend; the strip maps each code to
 * customer copy (`reco_reason_*` in `public-strings.ts`).
 */
export const RECOMMENDATION_REASONS = [
  "morning_combo",
  "evening_drink",
  "history_repeat",
] as const;
export type RecommendationReason = (typeof RECOMMENDATION_REASONS)[number];

/** One recommended item on the wire: what to render, and which copy to show. */
export interface RecommendationItem {
  itemId: string;
  reason: RecommendationReason;
}

/** `GET /recommendations/` response data (inside the standard envelope). */
export interface RecommendationsResponse {
  items: RecommendationItem[];
}

/**
 * `GET /recommendations/` query. Every field is optional — an empty query is a
 * 200 with an empty list. `history` travels comma-joined (one of the three
 * shapes the backend's `toStringArray` accepts) so axios never has to agree
 * with the server on a bracket format.
 */
export interface GetRecommendationsParams {
  /** Local hour of day the device reports, 0-23. */
  hour?: number;
  /** Menu item ids the device has already seen, newest-last, max 20. */
  history?: string[];
  /** Seconds the device lingered on the menu. Informational, never required. */
  dwellSeconds?: number;
  /** Menu (tenant) scope id; only items of this menu are considered. */
  menuId?: string;
  /** Menu slug scope; used when `menuId` is not supplied. */
  slug?: string;
}
