/**
 * Pure helpers for the media library (`/dashboard/media`) and the gallery
 * picker (`GalleryPickerDialog`). No DOM, no store — unit-testable with
 * vitest in Node.
 *
 * The slice reuses `removeMediaItem` / `normalizeMediaStats` so the reducer
 * stays a thin shell around decisions pinned here.
 */

/** The smallest shape the helpers need — the slice's `MediaView` satisfies it. */
export interface MediaFilterItem {
  id: string;
  filename: string;
  mimetype: string;
  size?: number | null;
}

/** Aggregate usage of the whole library (`GET /media/stats`). */
export interface MediaStats {
  count: number;
  bytes: number;
  /**
   * The plan's storage allowance in bytes. `null` = unlimited, `0` = storage
   * not included in the plan. Both draw no quota bar.
   */
  limitBytes: number | null;
}

/** Binary units, smallest first — 1024 steps, not SI 1000 steps. */
const BYTE_UNITS = [
  "بایت",
  "کیلوبایت",
  "مگابایت",
  "گیگابایت",
  "ترابایت",
] as const;

/**
 * A byte count as a short human string with Persian digits: «۵۱۲ بایت»,
 * «۱٫۵ کیلوبایت», «۱۰۰ مگابایت». Binary units (1024 steps) and at most one
 * decimal place, so a thumbnail caption stays one line at 300px.
 *
 * Keeps the largest unit that leaves the value at least 1 and below 1024
 * (100 MB stays «۱۰۰ مگابایت», it does not become «۰٫۱ گیگابایت»). Anything
 * not a finite, positive number is treated as 0 — «۰ بایت» — so a missing
 * `size` never prints «NaN» or a negative size.
 */
export function formatByteSize(bytes: number): string {
  const safe =
    typeof bytes === "number" && Number.isFinite(bytes) && bytes > 0 ? bytes : 0;

  let value = safe;
  let unit = 0;
  while (value >= 1024 && unit < BYTE_UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }

  const formatted = value.toLocaleString("fa-IR", {
    maximumFractionDigits: 1,
  });
  return `${formatted} ${BYTE_UNITS[unit]}`;
}

/**
 * Trim a raw search input into the canonical form sent to the server. Non-string
 * or blank input becomes an empty string, which means "no filter".
 */
export function normalizeMediaSearch(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Build the query params for `GET /media` from the page state. An empty
 * (normalized) search is omitted so the server returns the full list.
 *
 * Accepts either a params object (`{ page, limit, search }` / `{ pageSize }`)
 * or positional arguments `(page, limit, search)`.
 */
export function buildMediaListQuery(
  ...args: unknown[]
): { page?: number; limit?: number; search?: string } {
  let page: unknown;
  let limit: unknown;
  let search: unknown;
  const first = args[0];
  if (first && typeof first === "object" && !Array.isArray(first)) {
    const params = first as Record<string, unknown>;
    page = params.page ?? params.pageNumber;
    limit = params.limit ?? params.pageSize;
    search = params.search;
  } else {
    page = args[0];
    limit = args[1];
    search = args[2];
  }
  const normalized = normalizeMediaSearch(search);
  const result: { page?: number; limit?: number; search?: string } = {};
  if (typeof page === "number" && Number.isFinite(page)) result.page = page;
  if (typeof limit === "number" && Number.isFinite(limit)) result.limit = limit;
  if (normalized) result.search = normalized;
  return result;
}

export function filterMediaItems<T extends MediaFilterItem>(
  items: T[],
  query: string,
): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return items;
  return items.filter(
    (item) =>
      item.filename.toLowerCase().includes(q) ||
      item.mimetype.toLowerCase().includes(q),
  );
}

/** Byte total of the given rows (a page). Non-finite sizes count as zero. */
export function sumMediaBytes(items: Array<{ size?: number | null }>): number {
  return items.reduce((sum, item) => {
    const size = item.size;
    return (
      sum +
      (typeof size === "number" && Number.isFinite(size) && size > 0 ? size : 0)
    );
  }, 0);
}

/**
 * Which byte total the library page shows: the server aggregate when the
 * stats call landed, otherwise the current page's bytes. A rejected stats
 * call (`GET /media/stats` 404s until the backend lands it) must never blank
 * the card — hence the fallback.
 */
export function resolveTotalBytes(
  stats: MediaStats | null | undefined,
  pageBytes: number,
): number {
  if (
    stats &&
    typeof stats.bytes === "number" &&
    Number.isFinite(stats.bytes) &&
    stats.bytes >= 0
  ) {
    return stats.bytes;
  }
  return pageBytes;
}

/**
 * What the plan's storage allowance means for the next upload.
 * `unknown` is its own state: no stats reading has landed yet, and it is not
 * treated as unlimited (nor as blocked) by this helper.
 */
export type StorageGate =
  | "unknown"
  | "unlimited"
  | "not-in-plan"
  | "available"
  | "full";

/**
 * Decide whether a new file can be stored from the library's byte total and
 * the plan cap: `undefined` cap = unknown, `null` = unlimited, `0` = storage
 * not in the plan, otherwise full once usage reaches the cap.
 */
export function storageGate(
  usedBytes: number,
  limitBytes: number | null | undefined
): StorageGate {
  if (limitBytes === undefined) return "unknown";
  if (limitBytes === null) return "unlimited";
  if (limitBytes === 0) return "not-in-plan";
  if (!Number.isFinite(usedBytes)) return "available";
  return usedBytes >= limitBytes ? "full" : "available";
}

/**
 * Bytes left under the cap: `null` when there is no cap to measure against
 * (unlimited or unknown), never negative when usage is over the cap.
 */
export function remainingStorageBytes(
  usedBytes: number,
  limitBytes: number | null | undefined
): number | null {
  if (limitBytes === null || limitBytes === undefined) return null;
  const used =
    typeof usedBytes === "number" && Number.isFinite(usedBytes) && usedBytes > 0
      ? usedBytes
      : 0;
  return Math.max(0, limitBytes - used);
}

/**
 * Drop a deleted asset from the list and decrement the server total.
 * The total never goes below zero; deleting an id that is not listed still
 * decrements, because the server did delete one row.
 */
export function removeMediaItem<T extends { id: string }>(
  items: T[],
  total: number,
  id: string,
): { items: T[]; total: number } {
  return {
    items: items.filter((item) => item.id !== id),
    total: Math.max(0, total - 1),
  };
}

/**
 * Read `{ count, bytes, limitBytes }` out of a `GET /media/stats` envelope
 * payload. Returns `null` for anything else (missing stats, 404 envelope,
 * half-shaped row) so the slice keeps its previous stats instead of crashing.
 *
 * `limitBytes` is the only optional field: a missing / NaN / negative value
 * means "no quota bar" (`null`), while `0` is preserved — it means storage is
 * not in the plan, which is a different state from unlimited.
 */
export function normalizeMediaStats(data: unknown): MediaStats | null {
  if (!data || typeof data !== "object") return null;
  const { count, bytes, limitBytes } = data as {
    count?: unknown;
    bytes?: unknown;
    limitBytes?: unknown;
  };
  if (
    typeof count !== "number" ||
    !Number.isFinite(count) ||
    typeof bytes !== "number" ||
    !Number.isFinite(bytes)
  ) {
    return null;
  }
  return {
    count: Math.max(0, Math.floor(count)),
    bytes: Math.max(0, Math.floor(bytes)),
    limitBytes:
      typeof limitBytes === "number" &&
      Number.isFinite(limitBytes) &&
      limitBytes >= 0
        ? Math.floor(limitBytes)
        : null,
  };
}
