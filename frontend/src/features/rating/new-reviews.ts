/**
 * Client-side "new reviews" notice for the owner's ratings page.
 *
 * Ratings carry no server-side read/unread flag (a review is one row keyed by
 * `(itemId, deviceId)`), so "new" means "created since the owner last opened
 * the ratings page for this menu". The preference and that baseline live in
 * `localStorage` beside the other browser-only notification prefs — never in
 * Redux and never on the wire. The baseline is keyed by menu id so opening one
 * menu can never swallow the new reviews of another.
 *
 * The toggle itself sits inside the reviews section, as the product rule asks:
 * review notices belong to reviews, not to the messages inbox.
 */

export const RATING_NOTICE_STORAGE_KEY = "avyd:rating-notice";

export interface RatingNoticePrefs {
  /** Whether the "new reviews" banner is shown. Defaults to `true`. */
  showNewNotice: boolean;
  /** ISO baseline per menu id; `{}` before the first visit. */
  lastSeenByMenu: Record<string, string>;
}

export const DEFAULT_RATING_NOTICE_PREFS: RatingNoticePrefs = {
  showNewNotice: true,
  lastSeenByMenu: {},
};

function isParseableIso(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

/** Keep only entries with a non-empty menu id and a parseable timestamp. */
function sanitizeBaselines(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Record<string, string> = {};
  for (const [menuId, iso] of Object.entries(value as Record<string, unknown>)) {
    if (menuId && isParseableIso(iso)) out[menuId] = iso;
  }
  return out;
}

/**
 * Parse the stored JSON. A missing, corrupt or partial value falls back per
 * field, so one bad key never loses the other preference.
 */
export function readRatingNoticePrefs(raw: string | null): RatingNoticePrefs {
  if (!raw) return { ...DEFAULT_RATING_NOTICE_PREFS, lastSeenByMenu: {} };
  try {
    const parsed = JSON.parse(raw) as Partial<RatingNoticePrefs> | null;
    if (!parsed || typeof parsed !== "object") {
      return { ...DEFAULT_RATING_NOTICE_PREFS, lastSeenByMenu: {} };
    }
    return {
      showNewNotice:
        typeof parsed.showNewNotice === "boolean"
          ? parsed.showNewNotice
          : DEFAULT_RATING_NOTICE_PREFS.showNewNotice,
      lastSeenByMenu: sanitizeBaselines(parsed.lastSeenByMenu),
    };
  } catch {
    return { ...DEFAULT_RATING_NOTICE_PREFS, lastSeenByMenu: {} };
  }
}

export function serializeRatingNoticePrefs(prefs: RatingNoticePrefs): string {
  return JSON.stringify(prefs);
}

/**
 * Number of reviews created strictly after `baseline`.
 *
 * A `null`/invalid baseline is the first visit for that menu: nothing is "new"
 * yet, so the page establishes a baseline instead of dumping the whole review
 * history into a notice. Entries with a missing or unparseable `createdAt` are
 * ignored.
 */
export function countReviewsAfter(
  entries: readonly { createdAt?: unknown }[],
  baseline: string | null,
): number {
  if (!isParseableIso(baseline)) return 0;
  const after = Date.parse(baseline);
  let count = 0;
  for (const entry of entries) {
    if (!isParseableIso(entry.createdAt)) continue;
    if (Date.parse(entry.createdAt) > after) count += 1;
  }
  return count;
}
