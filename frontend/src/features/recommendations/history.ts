/**
 * Anonymous device history for recommendations (issue #182, slice 2 of #158).
 *
 * The history is a courtesy hint the device volunteers with
 * `GET /recommendations/`: the ids it has already seen, newest-last, bounded
 * to 20 so one request cannot grow without limit. Anonymous — no account is
 * read or written, and unknown ids are dropped rather than sent.
 *
 * SSR-safe by design: every entry point guards `window`, so the server render
 * and the dwell timer both read an empty history instead of throwing. PURE
 * EXCEPT STORAGE: `normalizeHistoryIds` is pure and spec'd; `readHistory` /
 * `appendHistoryIds` only touch `localStorage`.
 */

export const RECOMMENDATIONS_HISTORY_KEY = "avyd:recommendation-history";

/** Cap on device-side history ids per request (mirrors the backend bound). */
export const RECOMMENDATIONS_HISTORY_MAX = 20;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** True for values the backend would accept as a history id. */
export function isHistoryId(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value.trim());
}

/**
 * Normalise unknown input into a clean newest-last id list.
 *
 * Accepts the shapes a stored value can hold (array, single, comma-joined),
 * trims, drops empties and non-UUIDs, de-duplicates so a repeat moves to
 * the newest end, and caps at the newest 20.
 */
export function normalizeHistoryIds(input: unknown): string[] {
  const raw: unknown[] =
    input === undefined || input === null
      ? []
      : Array.isArray(input)
        ? input
        : [input];
  const flat: string[] = [];
  for (const entry of raw) {
    if (typeof entry !== "string") continue;
    for (const part of entry.split(",")) {
      const id = part.trim();
      if (id && UUID_RE.test(id)) flat.push(id);
    }
  }
  const ordered: string[] = [];
  for (const id of flat) {
    const at = ordered.indexOf(id);
    if (at !== -1) ordered.splice(at, 1);
    ordered.push(id);
  }
  return ordered.slice(-RECOMMENDATIONS_HISTORY_MAX);
}

function storage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Read the device history; `[]` on the server or when storage is missing. */
export function readHistory(): string[] {
  const store = storage();
  if (!store) return [];
  try {
    const raw = store.getItem(RECOMMENDATIONS_HISTORY_KEY);
    if (!raw) return [];
    return normalizeHistoryIds(JSON.parse(raw));
  } catch {
    return [];
  }
}

/**
 * Append ids to the device history (newest-last, capped at 20) and persist.
 * Invalid ids are dropped before they reach storage. Returns the new list.
 */
export function appendHistoryIds(ids: string | string[]): string[] {
  const next = normalizeHistoryIds([...readHistory(), ...normalizeHistoryIds(ids)]);
  try {
    storage()?.setItem(RECOMMENDATIONS_HISTORY_KEY, JSON.stringify(next));
  } catch {
    // Private mode / full storage: the in-memory list still applies to this
    // visit, so the recommendation request keeps its hint.
  }
  return next;
}
