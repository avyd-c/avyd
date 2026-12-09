import { formatNumber } from "@/libs/price";

/**
 * The presentation rules the dashboard trend view shares.
 *
 * Everything here is a pure function of its arguments: no JSX, no `chart.js`,
 * no store, no DOM. That is deliberate for the same reason it was for
 * `live-feed.ts`: the rules these helpers encode are the ones a trend view gets
 * wrong *silently* — a window drawn from a stale payload, a «+۹٪» badge invented
 * on an empty comparison window. The chart components cannot hold them (they
 * register Chart.js at module scope, which no Node-environment spec can
 * import), so they live here and `trend-view.spec.ts` pins them beside
 * `live-feed.spec.ts`.
 */

/** The windows the UI offers. `GET /orders/trend` accepts 1..30. */
export const TREND_WINDOWS = [7, 30] as const;

/** The one window the window picker holds in state. */
export type TrendWindow = (typeof TREND_WINDOWS)[number];

/** «۳۰ روز اخیر» — the window as Persian words. */
export function windowLabel(days: number): string {
  return `${formatNumber(days)} روز اخیر`;
}

/**
 * One bucket label from a `YYYY-MM-DD` local calendar day.
 *
 * The string is split and re-read as LOCAL midnight, because `new Date(date)`
 * on a bare `YYYY-MM-DD` is parsed as **UTC** midnight — which is the *previous*
 * local day for every zone **west** of UTC (New York renders «۱۵ مهر» for
 * `2026-10-08`). East of UTC it lands later the same day, and under `TZ=UTC`
 * the two readings coincide, so the shift is invisible in Tehran and only
 * observable in the Americas. Building the date from its parts is what makes the
 * label mean the same thing in every deployment.
 *
 * `fa-IR` renders the **Solar Hijri** calendar, so «۱۶ مهر» is deliberately not
 * the Gregorian day: the label is what a Persian owner reads off a calendar, and
 * the wire keeps the Gregorian key untouched.
 */
export function trendDayLabel(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  if (!year || !month || !day) return date;
  return new Date(year, month - 1, day).toLocaleDateString("fa-IR", {
    month: "short",
    day: "numeric",
  });
}

export type TrendChangeTone = "up" | "down" | "neutral";

/**
 * Signed change between two window totals, e.g. «+۱۲٪» / «-۸٪» /
 * «بدون تغییر» — or `null` when there is no honest comparison to draw.
 *
 * `previous === 0` is exactly that case: the ratio would be `Infinity`, and an
 * invented «+∞٪» badge is worse than no badge. A negative or non-finite base is
 * refused for the same reason.
 */
export function trendChange(
  current: number,
  previous: number
): { label: string; tone: TrendChangeTone } | null {
  if (!Number.isFinite(current) || !Number.isFinite(previous)) return null;
  if (previous <= 0) return null;

  const percent = Math.round(((current - previous) / previous) * 100);
  if (!Number.isFinite(percent)) return null;
  if (percent === 0) return { label: "بدون تغییر", tone: "neutral" };

  return {
    label: `${percent > 0 ? "+" : "-"}${formatNumber(Math.abs(percent))}٪`,
    tone: percent > 0 ? "up" : "down",
  };
}

export const CHANGE_TONE_CLASSES: Record<TrendChangeTone, string> = {
  up: "text-green-600 dark:text-green-500",
  down: "text-red-500",
  neutral: "text-gray-500 dark:text-gray-400",
};