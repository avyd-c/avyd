import { describe, expect, it } from "vitest";
import {
  ORDER_QUEUE_VERSION,
  parseOrderQueue,
  type OrderQueueEntry,
} from "./offline-queue";
import {
  REPLAY_BACKOFF_BASE_MS,
  REPLAY_BACKOFF_MAX_MS,
  REPLAY_ENTRY_STATE_LABEL,
  REPLAY_KIND_HINTS,
  isReplayableNow,
  parsePriceChange,
  planReplay,
  replayBackoffMs,
  replayEntryView,
  replayEntryViews,
  replayErrorInput,
  replayFollowUp,
  requeueEntry,
  shouldEnqueueOnCreateFailure,
} from "./offline-replay";

/**
 * The replay state machine (#291, slice C of #212).
 *
 * Only decisions are pinned here: which entry may go on the wire, how long a
 * failure waits, and what a conflict does to the queue. The storage layer is
 * covered by `offline-queue.spec.ts`; this spec builds entries through its
 * public parser so the two agree on the stored shape.
 */

/** One raw stored entry, every field overridable. */
function rawEntry(overrides: Record<string, unknown> = {}) {
  return {
    idempotencyKey: "key-1",
    kind: "manual",
    body: {
      menuId: "menu-1",
      items: [{ menuItemId: "item-1", qty: 1 }],
      type: "dine_in",
      customerName: "علی",
    },
    createdAt: "2026-06-01T12:00:00.000Z",
    attempts: 0,
    status: "queued",
    ...overrides,
  };
}

/** Parse raw entries through the real queue reader. */
function queue(...entries: unknown[]): OrderQueueEntry[] {
  return parseOrderQueue(
    JSON.stringify({ version: ORDER_QUEUE_VERSION, entries })
  );
}

function entry(overrides: Record<string, unknown> = {}): OrderQueueEntry {
  return queue(rawEntry(overrides))[0];
}

const NOW = Date.parse("2026-06-01T12:00:00.000Z");

describe("replayBackoffMs", () => {
  it("waits the base after the first failure", () => {
    expect(replayBackoffMs(0)).toBe(REPLAY_BACKOFF_BASE_MS);
    expect(replayBackoffMs(1)).toBe(REPLAY_BACKOFF_BASE_MS * 2);
  });

  it("doubles per attempt and caps at the ceiling", () => {
    expect(replayBackoffMs(2)).toBe(REPLAY_BACKOFF_BASE_MS * 4);
    expect(replayBackoffMs(3)).toBeGreaterThan(replayBackoffMs(2));
    expect(replayBackoffMs(50)).toBe(REPLAY_BACKOFF_MAX_MS);
  });

  it("treats nonsense as zero attempts instead of returning NaN", () => {
    expect(replayBackoffMs(Number.NaN)).toBe(REPLAY_BACKOFF_BASE_MS);
    expect(replayBackoffMs(-3)).toBe(REPLAY_BACKOFF_BASE_MS);
    expect(replayBackoffMs(1.9)).toBe(REPLAY_BACKOFF_BASE_MS * 2);
  });

  it("honours an explicit base and ceiling", () => {
    expect(replayBackoffMs(0, 100, 250)).toBe(100);
    expect(replayBackoffMs(5, 100, 250)).toBe(250);
    // A ceiling below the base cannot shorten the first wait below the base.
    expect(replayBackoffMs(0, 100, 10)).toBe(100);
  });
});

describe("replayFollowUp", () => {
  it("keeps the round going after a successful send", () => {
    expect(replayFollowUp({ type: "sent" })).toEqual({
      retryDelayMs: null,
      stop: false,
      needsAuth: false,
      blocked: false,
    });
  });

  it("backs off and stops the round on a transient failure", () => {
    const follow = replayFollowUp({ type: "failed", kind: "transient" }, 2);
    expect(follow).toMatchObject({ stop: true, needsAuth: false, blocked: false });
    expect(follow.retryDelayMs).toBe(replayBackoffMs(2));
  });

  it("jumps to the ceiling on throttling", () => {
    expect(
      replayFollowUp({ type: "failed", kind: "throttled" }, 0).retryDelayMs
    ).toBe(REPLAY_BACKOFF_MAX_MS);
  });

  it("stops for a session before anything else", () => {
    expect(replayFollowUp({ type: "failed", kind: "auth" })).toMatchObject({
      stop: true,
      needsAuth: true,
      retryDelayMs: null,
    });
  });

  it("blocks what only a human can resolve, without auto-retry", () => {
    for (const kind of [
      "price-conflict",
      "item-unavailable",
      "rejected",
    ] as const) {
      expect(replayFollowUp({ type: "failed", kind })).toMatchObject({
        retryDelayMs: null,
        blocked: true,
        needsAuth: false,
      });
    }
  });

  it("never auto-retries what the queue policy says a human must resolve", () => {
    for (const kind of ["price-conflict", "item-unavailable", "rejected"] as const) {
      expect(replayFollowUp({ type: "failed", kind }).retryDelayMs).toBeNull();
    }
  });
});

describe("planReplay", () => {
  it("waits while offline, signed out or locked by another tab", () => {
    expect(planReplay([entry()], { online: false, now: NOW })).toEqual({
      type: "wait",
      reason: "offline",
      delayMs: 0,
    });
    expect(
      planReplay([entry()], { online: true, now: NOW, needsAuth: true })
    ).toMatchObject({ type: "wait", reason: "auth" });
    expect(
      planReplay([entry()], { online: true, now: NOW, locked: false })
    ).toMatchObject({ type: "wait", reason: "locked" });
  });

  it("waits out a backoff window", () => {
    expect(
      planReplay([entry()], { online: true, now: NOW, retryAt: NOW + 4_000 })
    ).toEqual({ type: "wait", reason: "backoff", delayMs: 4_000 });
    expect(
      planReplay([entry()], { online: true, now: NOW + 4_000, retryAt: NOW })
    ).toMatchObject({ type: "send" });
  });

  it("keeps its precedence when several reasons combine", () => {
    const everyReason = {
      online: false,
      now: NOW,
      needsAuth: true,
      locked: false,
      retryAt: NOW + 4_000,
    };

    // A dead connection outranks auth, the lease and a backoff.
    expect(planReplay([entry()], everyReason)).toMatchObject({
      type: "wait",
      reason: "offline",
    });
    // A dead session outranks the lease and a backoff.
    expect(planReplay([entry()], { ...everyReason, online: true })).toMatchObject({
      type: "wait",
      reason: "auth",
    });
    // Another tab's lease outranks a backoff.
    expect(
      planReplay([entry()], { ...everyReason, online: true, needsAuth: false })
    ).toEqual({ type: "wait", reason: "locked", delayMs: 0 });
  });

  it("is idle with an empty or fully synced queue", () => {
    expect(planReplay([], { online: true, now: NOW })).toEqual({ type: "idle" });
    expect(
      planReplay(queue(rawEntry({ status: "synced" })), {
        online: true,
        now: NOW,
      })
    ).toEqual({ type: "idle" });
  });

  it("sends the oldest replayable entry", () => {
    const entries = queue(
      rawEntry({ idempotencyKey: "first" }),
      rawEntry({ idempotencyKey: "second" })
    );
    expect(planReplay(entries, { online: true, now: NOW })).toMatchObject({
      type: "send",
      entry: { idempotencyKey: "first" },
    });
  });

  it("skips synced history and entries a human has to resolve", () => {
    const entries = queue(
      rawEntry({ idempotencyKey: "synced", status: "synced" }),
      rawEntry({
        idempotencyKey: "price",
        status: "failed",
        conflict: "price-conflict",
      }),
      rawEntry({ idempotencyKey: "rejected", status: "failed", conflict: "rejected" }),
      rawEntry({ idempotencyKey: "next" })
    );
    expect(planReplay(entries, { online: true, now: NOW })).toMatchObject({
      type: "send",
      entry: { idempotencyKey: "next" },
    });
  });

  it("retries a transient, throttled or auth failure on its own", () => {
    for (const conflict of ["transient", "throttled", "auth"] as const) {
      const entries = queue(
        rawEntry({ idempotencyKey: conflict, status: "failed", conflict })
      );
      expect(isReplayableNow(entries[0])).toBe(true);
      expect(planReplay(entries, { online: true, now: NOW })).toMatchObject({
        type: "send",
        entry: { idempotencyKey: conflict },
      });
    }
  });

  it("never replays a public order from the dashboard", () => {
    const entries = queue(
      rawEntry({
        idempotencyKey: "public",
        kind: "public",
        body: {
          items: [{ menuItemId: "item-1", qty: 1 }],
          type: "takeaway",
          customerName: "سارا",
          lang: "fa",
        },
      })
    );
    expect(isReplayableNow(entries[0])).toBe(false);
    expect(planReplay(entries, { online: true, now: NOW })).toEqual({
      type: "idle",
    });
  });
});

describe("replayErrorInput", () => {
  it("reads the envelope a thunk rejects with", () => {
    expect(
      replayErrorInput({
        statusCode: 409,
        success: false,
        message: "این کلید سفارش قبلاً ثبت شده است.",
        errors: [{ field: "(body)", code: "order.create_idempotency_conflict", message: "…" }],
      })
    ).toEqual({
      status: 409,
      code: "order.create_idempotency_conflict",
      message: "این کلید سفارش قبلاً ثبت شده است.",
    });
  });

  it("reads a raw axios error", () => {
    expect(
      replayErrorInput({
        message: "Request failed with status code 429",
        response: {
          status: 429,
          data: { statusCode: 429, message: "Too many requests" },
        },
      })
    ).toEqual({ status: 429, message: "Too many requests" });
  });

  it("reads the string a network failure rejects with as a message only", () => {
    expect(replayErrorInput("خطای ناشناخته رخ داد.")).toEqual({
      message: "خطای ناشناخته رخ داد.",
    });
  });

  it("reads anything unreadable as no information", () => {
    expect(replayErrorInput(null)).toEqual({});
    expect(replayErrorInput(42)).toEqual({});
    expect(replayErrorInput("")).toEqual({});
  });
});

describe("shouldEnqueueOnCreateFailure", () => {
  it("parks only what time can fix", () => {
    expect(shouldEnqueueOnCreateFailure("transient")).toBe(true);
    expect(shouldEnqueueOnCreateFailure("throttled")).toBe(true);
    for (const kind of [
      "auth",
      "price-conflict",
      "item-unavailable",
      "rejected",
    ] as const) {
      expect(shouldEnqueueOnCreateFailure(kind)).toBe(false);
    }
  });
});

describe("parsePriceChange", () => {
  it("reads old and new prices out of the Persian message", () => {
    expect(
      parsePriceChange("قیمت از ۱۲۰٬۰۰۰ تومان به ۱۵۰٬۰۰۰ تومان تغییر کرده است")
    ).toEqual({ from: 120_000, to: 150_000 });
    expect(parsePriceChange("مبلغ قبلی ۱۵۰,۰۰۰ و مبلغ جدید ۱۸۰٬۰۰۰")).toEqual({
      from: 150_000,
      to: 180_000,
    });
  });

  it("reads a single number as the new price", () => {
    expect(parsePriceChange("قیمت جدید: ۱۵۰٬۰۰۰")).toEqual({ to: 150_000 });
  });

  it("reads no price as null", () => {
    expect(parsePriceChange(undefined)).toBeNull();
    expect(parsePriceChange("")).toBeNull();
    expect(parsePriceChange("این آیتم قابل سفارش نیست.")).toBeNull();
    expect(parsePriceChange("قیمت ۰")).toBeNull();
  });

  it("collapses the same number repeated instead of faking a change", () => {
    expect(parsePriceChange("قیمت ۱۵۰٬۰۰۰ (۱۵۰,۰۰۰)")).toEqual({ to: 150_000 });
  });
});

describe("requeueEntry", () => {
  it("keeps the key and body but clears the failure", () => {
    const failed = entry({
      status: "failed",
      attempts: 3,
      lastError: "قیمت تغییر کرد",
      conflict: "price-conflict",
    });

    const next = requeueEntry(failed);
    expect(next.idempotencyKey).toBe(failed.idempotencyKey);
    expect(next.body).toEqual(failed.body);
    expect(next.kind).toBe(failed.kind);
    expect(next.createdAt).toBe(failed.createdAt);
    expect(next.status).toBe("queued");
    expect(next.attempts).toBe(0);
    expect(next.lastError).toBeUndefined();
    expect(next.conflict).toBeUndefined();
  });

  it("keeps a public entry public", () => {
    const pub = entry({
      kind: "public",
      body: {
        items: [{ menuItemId: "item-1", qty: 1 }],
        type: "takeaway",
        customerName: "سارا",
        lang: "fa",
      },
      status: "failed",
      conflict: "rejected",
    });

    expect(requeueEntry(pub)).toMatchObject({ kind: "public", status: "queued" });
  });
});

describe("replayEntryView(s)", () => {
  it("labels a queued entry and keeps it actionable only by discard", () => {
    const view = replayEntryView(entry());
    expect(view).toMatchObject({
      state: "queued",
      label: REPLAY_ENTRY_STATE_LABEL.queued,
      itemCount: 1,
      customerName: "علی",
      canRetry: false,
      canDiscard: true,
      needsResolution: false,
    });
  });

  it("shows the sending state over the stored status", () => {
    const view = replayEntryView(entry(), { sendingKey: "key-1" });
    expect(view.state).toBe("sending");
    expect(view.canDiscard).toBe(false);
  });

  it("turns a manual conflict into a resolution step", () => {
    const view = replayEntryView(
      entry({
        status: "failed",
        conflict: "price-conflict",
        lastError: "قیمت از ۱۲۰٬۰۰۰ به ۱۵۰٬۰۰۰ تغییر کرد",
      })
    );
    expect(view).toMatchObject({
      state: "blocked",
      needsResolution: true,
      canRetry: true,
      conflict: "price-conflict",
      priceChange: { from: 120_000, to: 150_000 },
    });
    expect(view.hint).toBe(REPLAY_KIND_HINTS["price-conflict"]);
  });

  it("keeps an auto-retried failure out of the resolution step", () => {
    const view = replayEntryView(
      entry({ status: "failed", conflict: "transient", lastError: "شبکه قطع است" })
    );
    expect(view).toMatchObject({
      state: "failed",
      needsResolution: false,
      canRetry: true,
      lastError: "شبکه قطع است",
    });
  });

  it("lists pending entries plus synced ones from this session only", () => {
    const entries = queue(
      rawEntry({ idempotencyKey: "old-synced", status: "synced" }),
      rawEntry({ idempotencyKey: "pending" }),
      rawEntry({ idempotencyKey: "just-synced", status: "synced" })
    );

    expect(replayEntryViews(entries).map((v) => v.key)).toEqual(["pending"]);
    // `just-synced` is only visible because it settled this session.
    expect(
      replayEntryViews(entries, { settledKeys: ["just-synced"] }).map((v) => v.key)
    ).toEqual(["pending", "just-synced"]);
  });

  it("does not offer a retry for a public entry this panel cannot replay", () => {
    const view = replayEntryView(
      entry({
        kind: "public",
        body: {
          items: [{ menuItemId: "item-1", qty: 2 }],
          type: "takeaway",
          customerName: "سارا",
          lang: "fa",
        },
      })
    );
    expect(view).toMatchObject({
      state: "blocked",
      canRetry: false,
      canDiscard: true,
      needsResolution: false,
      itemCount: 2,
    });
  });
});
