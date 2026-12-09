/**
 * Persian range presets for `/dashboard/reports`.
 *
 * Every preset resolves to a LOCAL NOON ISO string, not a bare `YYYY-MM-DD`:
 * the backend buckets by the process-local calendar day (`Asia/Tehran`), so a
 * midnight string built in another timezone can land on the previous day.
 * Noon keeps the same calendar day for every client offset from UTC-12 to
 * UTC+14. This is the same rule `JalaliDateField` follows.
 *
 * `custom` has no window of its own — the page keeps the two picked dates.
 */

export const RANGE_PRESETS = [
  { id: "today", label: "امروز" },
  { id: "yesterday", label: "دیروز" },
  { id: "7d", label: "۷ روز اخیر" },
  { id: "30d", label: "۳۰ روز اخیر" },
  { id: "custom", label: "سفارشی" },
] as const;

export type RangePresetId = (typeof RANGE_PRESETS)[number]["id"];

/** A resolved preset window. Both sides are inclusive calendar days. */
export interface PresetRange {
  from: string;
  to: string;
}

/** Local noon of the day `date` falls on, as an ISO 8601 string. */
function noonISO(date: Date): string {
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
    12
  ).toISOString();
}

/** Calendar-day arithmetic through the local `setDate`, so DST cannot shift it. */
function addDays(date: Date, days: number): Date {
  const next = new Date(date.getTime());
  next.setDate(next.getDate() + days);
  return next;
}

/**
 * The inclusive window for a preset, or `null` for `custom`.
 *
 * `today`/`yesterday` are one-day windows; `7d` covers six days before today
 * plus today (seven calendar days), and `30d` covers twenty-nine days before
 * today plus today. Both ends are local noon, so the backend's local calendar
 * day matches the day the owner picked.
 */
export function presetRange(
  id: RangePresetId,
  now: Date = new Date()
): PresetRange | null {
  if (id === "custom") return null;

  const today = noonISO(now);
  if (id === "today") return { from: today, to: today };

  if (id === "yesterday") {
    const yesterday = noonISO(addDays(now, -1));
    return { from: yesterday, to: yesterday };
  }

  const days = id === "7d" ? 6 : 29;
  return { from: noonISO(addDays(now, -days)), to: today };
}
