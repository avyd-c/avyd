import { afterEach, describe, expect, it } from "vitest";
import {
  appendHistoryIds,
  isHistoryId,
  normalizeHistoryIds,
  readHistory,
  RECOMMENDATIONS_HISTORY_MAX,
} from "./history";

/**
 * Device history for recommendations (issue #182): a newest-last, capped,
 * UUID-only list that survives SSR. Pure helpers only — see
 * `CONVENTIONS-frontend.md`.
 */

const uuid = (seed: number) =>
  `00000000-0000-4000-8000-${seed.toString(16).padStart(12, "0")}`;

function stubWindow() {
  const backing = new Map<string, string>();
  (globalThis as unknown as { window?: unknown }).window = {
    localStorage: {
      getItem: (key: string) => backing.get(key) ?? null,
      setItem: (key: string, value: string) => {
        backing.set(key, value);
      },
      removeItem: (key: string) => {
        backing.delete(key);
      },
    },
  };
}

afterEach(() => {
  delete (globalThis as unknown as { window?: unknown }).window;
});

describe("isHistoryId", () => {
  it("accepts UUIDs and rejects everything else", () => {
    expect(isHistoryId(uuid(1))).toBe(true);
    expect(isHistoryId(uuid(255).toUpperCase())).toBe(true);
    expect(isHistoryId("not-an-id")).toBe(false);
    expect(isHistoryId(uuid(1).slice(0, 35))).toBe(false);
    expect(isHistoryId("")).toBe(false);
    expect(isHistoryId(null)).toBe(false);
    expect(isHistoryId(123)).toBe(false);
  });
});

describe("normalizeHistoryIds", () => {
  it("returns [] for missing or non-string input", () => {
    expect(normalizeHistoryIds(undefined)).toEqual([]);
    expect(normalizeHistoryIds(null)).toEqual([]);
    expect(normalizeHistoryIds(42)).toEqual([]);
    expect(normalizeHistoryIds([null, 7, {}])).toEqual([]);
  });

  it("trims, splits comma-joined values and drops invalid ids", () => {
    expect(
      normalizeHistoryIds([
        `  ${uuid(1)} `,
        `${uuid(2)},${uuid(3)}`,
        "junk",
        "",
        `${uuid(4)}, junk ,`,
      ])
    ).toEqual([uuid(1), uuid(2), uuid(3), uuid(4)]);
  });

  it("accepts a single id outside an array", () => {
    expect(normalizeHistoryIds(uuid(9))).toEqual([uuid(9)]);
  });

  it("de-duplicates so a repeat moves to the newest end", () => {
    expect(
      normalizeHistoryIds([uuid(1), uuid(2), uuid(1)])
    ).toEqual([uuid(2), uuid(1)]);
  });

  it("caps at the newest 20", () => {
    const ids = Array.from({ length: 25 }, (_, i) => uuid(i + 1));
    expect(RECOMMENDATIONS_HISTORY_MAX).toBe(20);
    expect(normalizeHistoryIds(ids)).toEqual(ids.slice(-20));
  });

  it("keeps the newest 20 when a repeat overlaps the cap", () => {
    const ids = Array.from({ length: 21 }, (_, i) => uuid(i + 1));
    // Re-seeing the oldest moves it to the newest end; the second-oldest
    // falls off the cap instead — and the list stays capped at 20.
    expect(normalizeHistoryIds([...ids, uuid(1)])).toEqual([
      ...ids.slice(2),
      uuid(1),
    ]);
  });
});

describe("readHistory", () => {
  it("returns [] with no window (SSR)", () => {
    expect(readHistory()).toEqual([]);
  });

  it("returns [] for missing or corrupt storage", () => {
    stubWindow();
    expect(readHistory()).toEqual([]);
  });
});

describe("appendHistoryIds", () => {
  it("persists newest-last and reads back", () => {
    stubWindow();
    appendHistoryIds([uuid(1), uuid(2)]);
    appendHistoryIds(uuid(3));
    expect(readHistory()).toEqual([
      uuid(1),
      uuid(2),
      uuid(3),
    ]);
  });

  it("moves a repeat to the newest end and stays capped", () => {
    stubWindow();
    const ids = Array.from({ length: 20 }, (_, i) => uuid(i + 1));
    appendHistoryIds(ids);
    appendHistoryIds([uuid(1), uuid(21)]);
    expect(readHistory()).toEqual([
      ...ids.slice(2),
      uuid(1),
      uuid(21),
    ]);
    expect(readHistory()).toHaveLength(20);
  });

  it("drops invalid ids before persisting", () => {
    stubWindow();
    expect(appendHistoryIds(["junk", uuid(5), ""])).toEqual([
      uuid(5),
    ]);
  });
});
