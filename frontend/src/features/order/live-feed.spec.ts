import { describe, it, expect } from "vitest";
import {
  FEED_POLL_MS,
  POLL_BACKOFF_STEP_MS,
  POLL_MAX_MS,
  TRACK_POLL_MS,
  backoffDelay,
  canPoll,
  detectNewIds,
  freshItems,
  isTerminalStatus,
  isThrottled,
  nextSince,
  shouldRefetch,
  statusOf,
} from "./live-feed";
import type { OrderFeedItemType } from "@/store/order/orderSlice";

/**
 * The poller's two rules: when to reload the board, and when to slow down. Both
 * fail quietly when wrong — an over-eager poll spends the rate limit, an
 * over-eager refetch blanks a row the owner is reading — so they are pinned
 * here. Pure helpers only, no DOM: see `CONVENTIONS-frontend.md`.
 */

const item = (over: Partial<OrderFeedItemType> = {}): OrderFeedItemType => ({
  id: "o1",
  orderNumber: "#1042",
  type: "dine_in",
  table: "۴",
  customerName: "زهرا",
  status: "pending",
  total: 450000,
  createdAt: "2026-10-15T10:00:00.000Z",
  updatedAt: "2026-10-15T10:05:00.000Z",
  ...over,
});

describe("shouldRefetch", () => {
  it("refetches only when the server says something changed", () => {
    expect(shouldRefetch({ hasChanges: true })).toBe(true);
    expect(shouldRefetch({ hasChanges: false })).toBe(false);
  });

  it("treats a missing payload as no changes", () => {
    expect(shouldRefetch(null)).toBe(false);
    expect(shouldRefetch(undefined)).toBe(false);
    expect(shouldRefetch({})).toBe(false);
  });
});

describe("detectNewIds", () => {
  it("returns only ids the board has never seen", () => {
    const ids = detectNewIds(["o1", "o2"], [item({ id: "o1" }), item({ id: "o3" })]);
    expect(ids).toEqual(["o3"]);
  });

  it("keeps the feed order of several new rows", () => {
    const ids = detectNewIds([], [
      item({ id: "o5" }),
      item({ id: "o4" }),
      item({ id: "o3" }),
    ]);
    expect(ids).toEqual(["o5", "o4", "o3"]);
  });

  it("dedupes a row the inclusive since boundary repeats", () => {
    const ids = detectNewIds([], [item({ id: "o9" }), item({ id: "o9" })]);
    expect(ids).toEqual(["o9"]);
  });

  it("ignores rows without an id and an absent payload", () => {
    expect(detectNewIds([], [item({ id: "" })])).toEqual([]);
    expect(detectNewIds([], null)).toEqual([]);
    expect(detectNewIds([], undefined)).toEqual([]);
  });
});

describe("freshItems", () => {
  it("hands back the rows themselves, not just their ids", () => {
    const fresh = freshItems(["o1"], [item({ id: "o1" }), item({ id: "o2" })]);
    expect(fresh).toHaveLength(1);
    expect(fresh[0].orderNumber).toBe("#1042");
  });
});

describe("backoffDelay", () => {
  it("waits one more step per consecutive failure", () => {
    expect(backoffDelay(FEED_POLL_MS, 0)).toBe(FEED_POLL_MS);
    expect(backoffDelay(FEED_POLL_MS, 1)).toBe(
      FEED_POLL_MS + POLL_BACKOFF_STEP_MS
    );
    expect(backoffDelay(TRACK_POLL_MS, 2)).toBe(
      TRACK_POLL_MS + 2 * POLL_BACKOFF_STEP_MS
    );
  });

  it("never grows past the ceiling", () => {
    expect(backoffDelay(FEED_POLL_MS, 50)).toBe(POLL_MAX_MS);
  });

  it("accepts a lower ceiling and never returns less than the base", () => {
    expect(backoffDelay(FEED_POLL_MS, 3, 45_000)).toBe(45_000);
    expect(backoffDelay(FEED_POLL_MS, 0, 5_000)).toBe(FEED_POLL_MS);
  });

  it("survives a nonsensical base or failure count", () => {
    expect(backoffDelay(0, 1)).toBeGreaterThan(0);
    expect(backoffDelay(Number.NaN, 1)).toBeGreaterThan(0);
    expect(backoffDelay(FEED_POLL_MS, -3)).toBe(FEED_POLL_MS);
    expect(backoffDelay(FEED_POLL_MS, Number.NaN)).toBe(FEED_POLL_MS);
  });
});

describe("nextSince", () => {
  it("advances to the server time on a complete page", () => {
    expect(nextSince("2026-10-15T10:00:00.000Z", "2026-10-15T10:05:00.000Z", false))
      .toBe("2026-10-15T10:05:00.000Z");
  });

  it("keeps the previous boundary while more changes are waiting", () => {
    expect(nextSince("2026-10-15T10:00:00.000Z", "2026-10-15T10:05:00.000Z", true))
      .toBe("2026-10-15T10:00:00.000Z");
  });

  it("returns the watermark verbatim, including a non-ISO boundary", () => {
    expect(nextSince(undefined, "not-a-date", false)).toBe("not-a-date");
    expect(nextSince(undefined, undefined, false)).toBeUndefined();
  });

  it("never moves the boundary backwards on an empty server time", () => {
    expect(nextSince("2026-10-15T10:00:00.000Z", "  ", false)).toBe(
      "2026-10-15T10:00:00.000Z"
    );
    expect(nextSince("2026-10-15T10:00:00.000Z", null, true)).toBe(
      "2026-10-15T10:00:00.000Z"
    );
  });
});

describe("canPoll", () => {
  it("polls only on a visible, connected browser", () => {
    expect(canPoll(true, true)).toBe(true);
    expect(canPoll(false, true)).toBe(false);
    expect(canPoll(true, false)).toBe(false);
    expect(canPoll(false, false)).toBe(false);
  });
});

describe("isTerminalStatus", () => {
  it("stops the poller only on a final state", () => {
    expect(isTerminalStatus("completed")).toBe(true);
    expect(isTerminalStatus("cancelled")).toBe(true);
    for (const status of ["pending", "confirmed", "preparing", "ready", "served"]) {
      expect(isTerminalStatus(status)).toBe(false);
    }
    expect(isTerminalStatus(undefined)).toBe(false);
    expect(isTerminalStatus(null)).toBe(false);
  });
});

describe("statusOf / isThrottled", () => {
  it("reads the status a thunk rejected with — the envelope", () => {
    expect(statusOf({ statusCode: 429, message: "Too many" })).toBe(429);
    expect(statusOf({ statusCode: 500 })).toBe(500);
  });

  it("falls back to a wrapped axios error", () => {
    expect(statusOf({ response: { status: 429 } })).toBe(429);
  });

  it("returns undefined for anything else", () => {
    expect(statusOf(null)).toBeUndefined();
    expect(statusOf("خطای ناشناخته رخ داد.")).toBeUndefined();
    expect(statusOf({ message: "no status here" })).toBeUndefined();
  });

  it("spots a throttled poll", () => {
    expect(isThrottled({ statusCode: 429 })).toBe(true);
    expect(isThrottled({ statusCode: 500 })).toBe(false);
    expect(isThrottled("network down")).toBe(false);
  });
});
