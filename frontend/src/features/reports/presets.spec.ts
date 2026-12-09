import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RANGE_PRESETS, presetRange } from "./presets";

/**
 * Preset windows must stay on the owner's local calendar day. Fake timers pin
 * "now" to 00:30 on 2 November 2026 (local), so the 7d/30d windows cross the
 * October → November boundary and a UTC round-trip would be visible.
 */

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 10, 2, 0, 30));
});

afterEach(() => {
  vi.useRealTimers();
});

const noon = (year: number, monthIndex: number, day: number) =>
  new Date(year, monthIndex, day, 12).toISOString();

describe("RANGE_PRESETS", () => {
  it("exposes the five ids in display order with Persian labels", () => {
    expect(RANGE_PRESETS.map((preset) => preset.id)).toEqual([
      "today",
      "yesterday",
      "7d",
      "30d",
      "custom",
    ]);
    expect(RANGE_PRESETS.map((preset) => preset.label)).toEqual([
      "امروز",
      "دیروز",
      "۷ روز اخیر",
      "۳۰ روز اخیر",
      "سفارشی",
    ]);
  });
});

describe("presetRange", () => {
  it("resolves today as a one-day noon window", () => {
    expect(presetRange("today")).toEqual({
      from: noon(2026, 10, 2),
      to: noon(2026, 10, 2),
    });
  });

  it("resolves yesterday as the previous local day", () => {
    expect(presetRange("yesterday")).toEqual({
      from: noon(2026, 10, 1),
      to: noon(2026, 10, 1),
    });
  });

  it("resolves 7d as six days before today through today, across a month boundary", () => {
    expect(presetRange("7d")).toEqual({
      from: noon(2026, 9, 27),
      to: noon(2026, 10, 2),
    });
  });

  it("resolves 30d as twenty-nine days before today through today", () => {
    expect(presetRange("30d")).toEqual({
      from: noon(2026, 9, 4),
      to: noon(2026, 10, 2),
    });
  });

  it("returns null for custom (the page owns both dates)", () => {
    expect(presetRange("custom")).toBeNull();
  });

  it("keeps every side at local noon so the backend's day never shifts", () => {
    for (const id of ["today", "yesterday", "7d", "30d"] as const) {
      const range = presetRange(id);
      expect(range).not.toBeNull();
      for (const side of [range!.from, range!.to]) {
        const date = new Date(side);
        expect(date.getHours()).toBe(12);
        expect(date.getMinutes()).toBe(0);
      }
    }
  });

  it("accepts an explicit now instead of the clock", () => {
    expect(presetRange("today", new Date(2026, 0, 1, 23, 59))).toEqual({
      from: noon(2026, 0, 1),
      to: noon(2026, 0, 1),
    });
  });
});
