import { describe, it, expect } from "vitest";
import {
  FEED_POLL_MS,
  POLL_BACKOFF_STEP_MS,
  POLL_MAX_MS,
  TRACK_POLL_MS,
  advanceWalk,
  backoffDelay,
  canPoll,
  detectNewIds,
  feedWalkQuery,
  freshItems,
  isTerminalStatus,
  isThrottled,
  shouldRefetch,
  statusOf,
  walkHasCursor,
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

/** Fixed instants so a page's serverTime is easy to tell apart from the floor. */
const S0 = "2026-12-11T08:00:00.000Z";
const T1 = "2026-12-11T08:05:00.000Z";
const T2 = "2026-12-11T08:06:00.000Z";
const T3 = "2026-12-11T08:07:00.000Z";
const C1 = "2026-12-11T08:04:59.123Z";
const C2 = "2026-12-11T08:04:58.123Z";
const I1 = "11111111-1111-4111-8111-111111111111";
const I2 = "22222222-2222-4222-8222-222222222222";

describe("feedWalkQuery", () => {
  it("sends only the floor on a fresh poll", () => {
    expect(feedWalkQuery({ since: S0 })).toEqual({ since: S0 });
    expect(feedWalkQuery({})).toEqual({});
  });

  it("sends the cursor pair next to the unchanged floor", () => {
    expect(
      feedWalkQuery({ since: S0, cursorUpdatedAt: C1, cursorId: I1 })
    ).toEqual({ since: S0, cursorUpdatedAt: C1, cursorId: I1 });
  });

  it("never sends half a pair", () => {
    expect(feedWalkQuery({ since: S0, cursorUpdatedAt: C1 })).toEqual({
      since: S0,
    });
    expect(feedWalkQuery({ since: S0, cursorId: I1 })).toEqual({ since: S0 });
  });
});

describe("walkHasCursor", () => {
  it("needs both halves", () => {
    expect(walkHasCursor({ cursorUpdatedAt: C1, cursorId: I1 })).toBe(true);
    expect(walkHasCursor({ cursorUpdatedAt: C1 })).toBe(false);
    expect(walkHasCursor({ cursorId: I1 })).toBe(false);
    expect(walkHasCursor({})).toBe(false);
  });
});

describe("advanceWalk", () => {
  it("walks page 1 → page 2 → final page and advances to the FIRST page's serverTime", () => {
    let walk = advanceWalk(
      { since: S0 },
      { serverTime: T1, hasMore: true, nextCursorUpdatedAt: C1, nextCursorId: I1 }
    );
    expect(walk).toEqual({
      since: S0,
      walkSince: T1,
      cursorUpdatedAt: C1,
      cursorId: I1,
    });
    expect(feedWalkQuery(walk)).toEqual({
      since: S0,
      cursorUpdatedAt: C1,
      cursorId: I1,
    });

    walk = advanceWalk(walk, {
      serverTime: T2,
      hasMore: true,
      nextCursorUpdatedAt: C2,
      nextCursorId: I2,
    });
    // The cursor moves; the floor and the walk's own serverTime do not.
    expect(walk).toEqual({
      since: S0,
      walkSince: T1,
      cursorUpdatedAt: C2,
      cursorId: I2,
    });

    walk = advanceWalk(walk, {
      serverTime: T3,
      hasMore: false,
      nextCursorUpdatedAt: null,
      nextCursorId: null,
    });
    // T1, never T3: the later pages can miss a concurrent update.
    expect(walk).toEqual({ since: T1 });
    expect(feedWalkQuery(walk)).toEqual({ since: T1 });
  });

  it("opens a walk on a fresh poll and advances to its serverTime when the page is complete", () => {
    expect(advanceWalk({}, { serverTime: T1, hasMore: false })).toEqual({
      since: T1,
    });
  });

  it("stops the walk on an old server that has more but sends no cursor", () => {
    const walk = {
      since: S0,
      walkSince: T1,
      cursorUpdatedAt: C1,
      cursorId: I1,
    };
    expect(
      advanceWalk(walk, {
        serverTime: T2,
        hasMore: true,
        nextCursorUpdatedAt: null,
        nextCursorId: null,
      })
    ).toEqual({ since: S0 });
  });

  it("ignores a half cursor pair from the server", () => {
    expect(
      advanceWalk(
        { since: S0 },
        {
          serverTime: T1,
          hasMore: true,
          nextCursorUpdatedAt: C1,
          nextCursorId: null,
        }
      )
    ).toEqual({ since: S0 });
  });

  it("does not move on a failed or empty response", () => {
    const walk = {
      since: S0,
      walkSince: T1,
      cursorUpdatedAt: C1,
      cursorId: I1,
    };
    expect(advanceWalk(walk, null)).toBe(walk);
    expect(advanceWalk(walk, undefined)).toBe(walk);
  });

  it("keeps the floor when the server time is missing or blank", () => {
    expect(advanceWalk({ since: S0 }, { hasMore: false })).toEqual({
      since: S0,
    });
    expect(advanceWalk({ since: S0 }, { serverTime: "  ", hasMore: false })).toEqual(
      { since: S0 }
    );
  });

  it("never moves the floor backwards on a continuation page", () => {
    // A malformed walk with a cursor but no walkSince still keeps `since`.
    expect(
      advanceWalk(
        { since: S0, cursorUpdatedAt: C1, cursorId: I1 },
        { serverTime: T2, hasMore: false }
      )
    ).toEqual({ since: S0 });
  });
});

describe("walk page dedupe", () => {
  it("drops the boundary row repeated across two pages (inclusive floor)", () => {
    const ts = "2026-12-11T08:04:59.123Z";
    const page1 = [
      item({ id: "b", updatedAt: ts }),
      item({ id: "a", updatedAt: ts }),
    ];
    const page2 = [
      item({ id: "a", updatedAt: ts }),
      item({ id: "c", updatedAt: ts }),
    ];

    const seen = new Set<string>();
    const first = freshItems([...seen], page1);
    first.forEach((row) => seen.add(row.id));
    const second = freshItems([...seen], page2);

    expect(first.map((row) => row.id)).toEqual(["b", "a"]);
    expect(second.map((row) => row.id)).toEqual(["c"]);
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
