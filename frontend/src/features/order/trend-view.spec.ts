import { describe, it, expect } from "vitest";
import {
  TREND_WINDOWS,
  trendChange,
  trendDayLabel,
  windowLabel,
} from "./trend-view";
import { formatNumber, normalizeDigits } from "@/libs/price";

/**
 * The rules a trend view gets wrong silently: a window drawn from a payload for
 * another window, a flat zero line standing in for a business with no sales, and
 * a «+۹٪» badge invented on a comparison window that came back empty. Pure
 * helpers only, no DOM: see `CONVENTIONS-frontend.md`.
 */

/**
 * What a label carries as digits, Persian turned back into Latin — the
 * assertions below read that number, never the prose around it.
 */
const digitsIn = (label: string) => normalizeDigits(label);

/**
 * The bucket string fa-IR spells for `date`, pinned to UTC so the *expectation*
 * cannot drift with the timezone of whatever machine runs the suite. Both sides
 * go through the same `Intl` call, so this pins the rendering rather than the
 * ICU data.
 */
const faBucket = (date: string) =>
  new Date(date).toLocaleDateString("fa-IR", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });

/** `trendDayLabel` as a reader in another timezone sees it. */
const labelIn = (tz: string, date: string) => {
  const previous = process.env.TZ;
  process.env.TZ = tz;
  try {
    return trendDayLabel(date);
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
};

describe("TREND_WINDOWS / windowLabel", () => {
  it("offers only the windows GET /orders/trend accepts", () => {
    expect(TREND_WINDOWS).toEqual([7, 30]);
  });

  it("names a window in Persian words", () => {
    expect(windowLabel(7)).toBe(`${formatNumber(7)} روز اخیر`);
    expect(windowLabel(30)).toBe(`${formatNumber(30)} روز اخیر`);
  });
});

describe("trendDayLabel", () => {
  it("renders the bucket the date string names", () => {
    expect(trendDayLabel("2026-10-15")).toBe(faBucket("2026-10-15"));
    expect(trendDayLabel("2026-01-01")).toBe(faBucket("2026-01-01"));
  });

  it("reports the day inside the string, never the day a UTC parse would give", () => {
    // A bare `YYYY-MM-DD` handed to `new Date(string)` is read as UTC midnight,
    // so on any machine running west of UTC that instant is still the *previous*
    // local day and the label walks back with it — the 16th of October would be
    // labelled as the 15th. The helper re-reads the three numbers as a LOCAL
    // date, so which day the string names does not depend on who asks: 16
    // October is one day, and Tehran and New York must agree on it. That
    // comparison is the invariant, and it is on the date component both zones
    // derive rather than on the Persian prose, so it holds in any timezone —
    // including UTC, where the naive read happens to agree.
    expect(labelIn("America/New_York", "2026-10-16")).toBe(
      labelIn("Asia/Tehran", "2026-10-16")
    );
    // …and it is that day's own label, not the one before it.
    expect(labelIn("America/New_York", "2026-10-16")).not.toBe(
      labelIn("America/New_York", "2026-10-15")
    );
    // Same invariant across a month boundary: the first day of Farvardin is
    // 21 March 2026, so the naive read would drop the label into Esfand.
    expect(labelIn("America/New_York", "2026-03-21")).toBe(
      labelIn("Asia/Tehran", "2026-03-21")
    );
  });

  it("passes a string it cannot read straight through", () => {
    expect(trendDayLabel("")).toBe("");
    expect(trendDayLabel("نامشخص")).toBe("نامشخص");
  });
});

describe("trendChange", () => {
  it("draws no badge when there is no honest comparison", () => {
    // The null *is* the feature: a previous window of zero has no percentage to
    // claim, and a fabricated «+۹٪» badge would be worse than no badge at all.
    expect(trendChange(500_000, 0)).toBeNull();
    expect(trendChange(0, 0)).toBeNull();
    expect(trendChange(500_000, -1)).toBeNull();
  });

  it("refuses a non-finite total instead of printing NaN", () => {
    expect(trendChange(Number.NaN, 100)).toBeNull();
    expect(trendChange(100, Number.POSITIVE_INFINITY)).toBeNull();
    expect(trendChange(Number.NaN, Number.NaN)).toBeNull();
  });

  it("counts down when this window is smaller than the one before it", () => {
    const change = trendChange(80, 100);
    expect(change?.tone).toBe("down");
    expect(digitsIn(change?.label ?? "")).toBe("-20");
    expect(change?.label.endsWith("٪")).toBe(true);
  });

  it("counts up when this window is larger than the one before it", () => {
    const change = trendChange(112, 100);
    expect(change?.tone).toBe("up");
    expect(digitsIn(change?.label ?? "")).toBe("12");
    expect(change?.label.startsWith("+")).toBe(true);
  });

  it("says so in Persian when nothing moved", () => {
    expect(trendChange(100, 100)).toEqual({
      label: "بدون تغییر",
      tone: "neutral",
    });
  });
});
