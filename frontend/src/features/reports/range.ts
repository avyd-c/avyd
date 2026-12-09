import type { ReportSection, ReportsRange } from "./types";

/**
 * Pure date-range helpers for the reports overview (issue #188). No JSX, no
 * store, no DOM — the rules a range input gets wrong silently (an empty side
 * sent as a blank query key, a `YYYY-MM-DD` string mangled by a timezone
 * conversion, an inverted window dispatched at all) live here and
 * `range.spec.ts` pins them.
 */

const MS_PER_DAY = 86400000;

/**
 * Trim + validate one raw date-input value. Returns the trimmed string when it
 * parses as a date, `""` otherwise — so unparseable input can never reach the
 * wire. The value itself is never re-serialised: `new Date("2026-11-10")`
 * parses as UTC midnight, so a `toISOString()` round-trip would shift the
 * calendar day for zones behind UTC. The backend parses the same string with
 * `new Date(from)`, so sending it verbatim keeps both sides on one day.
 */
export function normalizeISODate(value: unknown): string {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (!trimmed) return "";
  return Number.isNaN(new Date(trimmed).getTime()) ? "" : trimmed;
}

/**
 * The exact query params for `GET /reports/overview`: only the sides that
 * survived normalisation are present, so empty input is stripped and no
 * `undefined` key is ever sent.
 */
export function stripEmpty(range: {
  from?: unknown;
  to?: unknown;
}): ReportsRange {
  const out: ReportsRange = {};
  const from = normalizeISODate(range.from);
  const to = normalizeISODate(range.to);
  if (from) out.from = from;
  if (to) out.to = to;
  return out;
}

/**
 * The exact query object for `GET /reports/overview`.
 *
 * `include` must be ONE comma-joined string: axios serialises an array as
 * `include[]=sales&include[]=shifts`, and the backend's
 * `whitelist + forbidNonWhitelisted` pipe rejects that with a 400. An empty
 * selection is omitted entirely (absent = every section server-side).
 *
 * Only sides that survived normalisation are present, so an empty input can
 * never reach the wire as `from=` / `to=`.
 */
export function reportParams(
  range: { from?: unknown; to?: unknown },
  include: readonly ReportSection[] = []
): Record<string, string> {
  const params: Record<string, string> = {};
  const { from, to } = stripEmpty(range);
  if (from) params.from = from;
  if (to) params.to = to;

  const sections = include.map((section) => section.trim()).filter(Boolean);
  if (sections.length > 0) params.include = sections.join(",");

  return params;
}

/**
 * Inclusive calendar-day count — both ends counted, so equality is one day.
 * Mirrors the backend's own counting, in owner-local days. `null` when either
 * side does not parse: an unmeasurable window is refused, never guessed.
 */
export function inclusiveDays(from: string, to: string): number | null {
  const start = new Date(from);
  const end = new Date(to);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return null;
  }
  const startDay = new Date(
    start.getFullYear(),
    start.getMonth(),
    start.getDate(),
  ).getTime();
  const endDay = new Date(
    end.getFullYear(),
    end.getMonth(),
    end.getDate(),
  ).getTime();
  return Math.floor((endDay - startDay) / MS_PER_DAY) + 1;
}

/** Local-midnight milliseconds for one parsed date, the report's day unit. */
function localDayStart(value: string): number {
  const date = new Date(value);
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
  ).getTime();
}

/**
 * Whether the picked window may be dispatched. An open-ended `to` means
 * today; a non-empty side that does not parse is a mistake; two valid sides
 * must not be inverted on their LOCAL calendar days (`from > to` is the
 * server's `reports.invalid_range`). Comparing instants would reject a
 * same-day "from noon, no end" before noon.
 */
export function isValidRange(
  from: unknown,
  to: unknown,
  now: Date = new Date(),
): boolean {
  const start = normalizeISODate(from);
  const end = normalizeISODate(to);
  // A side the user actually typed but that parses to nothing is a mistake,
  // not an open end — an empty raw string is the only honest absence.
  if (typeof from === "string" && from.trim() !== "" && !start) return false;
  if (typeof to === "string" && to.trim() !== "" && !end) return false;
  if (!start) return true;
  if (!end) return localDayStart(start) <= localDayStart(now.toISOString());
  return localDayStart(start) <= localDayStart(end);
}
