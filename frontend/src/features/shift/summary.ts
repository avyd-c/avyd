/**
 * Pure shift-summary helpers (DS v3 wave 3). No JSX, no I/O — safe for vitest.
 *
 * The shift surfaces render the same wire numbers in several places (the live
 * my-shift timer, the register-report cards, the shifts tables); the math they
 * share lives here so a clamping or sign rule is decided once.
 */

import { formatNumber } from "@/libs/price";

const MS_PER_HOUR = 3_600_000;

function toTimestamp(
  value: string | number | Date | null | undefined,
): number | null {
  if (value === null || value === undefined) return null;
  const ms = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Elapsed milliseconds between clock-in and now, never negative: a future
 * clock-in (clock skew) reads 0 instead of a negative timer. Unparseable
 * input is also 0 — an unmeasurable shift shows no elapsed time, never NaN.
 */
export function shiftElapsedMs(
  startedAt: string | number | Date | null | undefined,
  now: number,
): number {
  const start = toTimestamp(startedAt);
  if (start === null || !Number.isFinite(now)) return 0;
  return Math.max(0, now - start);
}

/**
 * Sales velocity: revenue per elapsed hour. Zero whenever there is no elapsed
 * time (or no valid sales figure) — dividing by zero would invent a rate for
 * a shift that has barely started.
 */
export function salesPerHour(sales: number, elapsedMs: number): number {
  if (!Number.isFinite(sales) || !Number.isFinite(elapsedMs) || elapsedMs <= 0) {
    return 0;
  }
  return sales / (elapsedMs / MS_PER_HOUR);
}

/**
 * Signed cash gap: counted minus expected. Negative means short, positive
 * means over — the sign is the information, so it is never absolutised.
 * Unknown sides count as 0.
 */
export function cashDifference(closing: number, expected: number): number {
  const counted = Number.isFinite(closing) ? closing : 0;
  const wanted = Number.isFinite(expected) ? expected : 0;
  return counted - wanted;
}

export interface SalesRankRow {
  sales: number;
}

/**
 * A new array sorted by `sales` descending. Ties keep their input order
 * (explicit index decoration, not reliance on engine stability) and the
 * input array is never mutated. Non-finite sales sort as 0.
 */
export function rankBySales<T extends SalesRankRow>(rows: readonly T[]): T[] {
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => {
      const aSales = Number.isFinite(a.row.sales) ? a.row.sales : 0;
      const bSales = Number.isFinite(b.row.sales) ? b.row.sales : 0;
      if (bSales !== aSales) return bSales - aSales;
      return a.index - b.index;
    })
    .map((entry) => entry.row);
}

/**
 * A shift length in Persian units: «۴۵ دقیقه»، «۲ ساعت»، «۲ ساعت و ۱۵ دقیقه».
 * Missing, negative or non-finite input is zero — a shift with no measurable
 * length is not a negative one.
 */
export function formatShiftDuration(
  minutes: number | string | null | undefined,
): string {
  const numeric = Number(minutes);
  if (!Number.isFinite(numeric) || numeric <= 0) return "۰ دقیقه";
  const total = Math.round(numeric);
  const hours = Math.floor(total / 60);
  const mins = total % 60;
  if (hours === 0) return `${formatNumber(mins)} دقیقه`;
  if (mins === 0) return `${formatNumber(hours)} ساعت`;
  return `${formatNumber(hours)} ساعت و ${formatNumber(mins)} دقیقه`;
}
