import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  CreateManualOrderBody,
  CreatePublicOrderBody,
} from "@/store/order/action";
import {
  ITEM_UNAVAILABLE_MARKERS,
  ORDER_QUEUE_KEY,
  ORDER_QUEUE_MAX_ENTRIES,
  ORDER_QUEUE_RETENTION_MS,
  ORDER_QUEUE_VERSION,
  PRICE_CONFLICT_MARKERS,
  REPLAY_CODE_KINDS,
  REPLAY_POLICIES,
  classifyReplayError,
  clearOrderQueue,
  enqueueOrder,
  getQueueEntry,
  markQueueEntryFailed,
  markQueueEntrySynced,
  newIdempotencyKey,
  parseOrderQueue,
  pendingQueueEntries,
  pruneQueueEntries,
  readOrderQueue,
  removeQueueEntry,
  writeOrderQueue,
} from "./offline-queue";

/**
 * The durable offline order queue (#289, slice A of #212).
 *
 * Storage is injected everywhere, so these run in the Node environment with a
 * fake `Storage` and never touch a DOM. The decisions pinned here are the ones
 * a replay gets wrong silently: a duplicate entry double-submits an order, a
 * dropped entry loses it, and a misread error retries what only a human can
 * resolve.
 */

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Minimal in-memory Storage; node has no localStorage. */
function fakeStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
  };
}

/** A storage that reads fine but refuses every write (quota/private mode). */
function fullStorage() {
  return {
    ...fakeStorage(),
    setItem: () => {
      throw new Error("QuotaExceededError");
    },
  };
}

function manualBody(
  overrides: Partial<CreateManualOrderBody> = {}
): CreateManualOrderBody {
  return {
    menuId: "menu-1",
    items: [{ menuItemId: "item-1", qty: 2 }],
    type: "dine-in",
    customerName: "علی",
    ...overrides,
  };
}

function publicBody(
  overrides: Partial<CreatePublicOrderBody> = {}
): CreatePublicOrderBody {
  return {
    items: [{ menuItemId: "item-1", qty: 1 }],
    type: "takeaway",
    customerName: "سارا",
    lang: "fa",
    ...overrides,
  };
}

/** The versioned envelope as it is stored. */
function envelope(entries: unknown[], version: unknown = ORDER_QUEUE_VERSION) {
  return JSON.stringify({ version, entries });
}

/** One raw stored entry; every field is overridable to stage a malformed one. */
function rawEntry(overrides: Record<string, unknown> = {}) {
  return {
    idempotencyKey: "key-1",
    kind: "manual",
    body: manualBody(),
    createdAt: "2026-06-01T12:00:00.000Z",
    attempts: 0,
    status: "queued",
    ...overrides,
  };
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// A pinned clock for the pure retention/boundary tests.
const NOW = Date.parse("2026-06-01T12:00:00.000Z");
const isoAt = (ms: number) => new Date(ms).toISOString();

/** A real-time-relative timestamp, for the storage-level tests. */
const msAgo = (ms: number) => new Date(Date.now() - ms).toISOString();

describe("parseOrderQueue", () => {
  it("reads a missing, empty or malformed payload as an empty queue", () => {
    expect(parseOrderQueue(null)).toEqual([]);
    expect(parseOrderQueue("")).toEqual([]);
    expect(parseOrderQueue("{not json")).toEqual([]);
    expect(parseOrderQueue(JSON.stringify([rawEntry()]))).toEqual([]);
    expect(parseOrderQueue(JSON.stringify({ entries: [] }))).toEqual([]);
    // Right version, but `entries` is not a list.
    expect(
      parseOrderQueue(JSON.stringify({ version: ORDER_QUEUE_VERSION, entries: {} }))
    ).toEqual([]);
  });

  it("reads an unknown envelope version as an empty queue", () => {
    expect(
      parseOrderQueue(envelope([rawEntry()], ORDER_QUEUE_VERSION + 1))
    ).toEqual([]);
  });

  it("drops every entry that could not be replayed", () => {
    const raw = envelope([
      null,
      "nope",
      {},
      rawEntry({ idempotencyKey: "" }),
      rawEntry({ kind: "refund" }),
      rawEntry({ body: "not an object" }),
      rawEntry({ body: { items: [], customerName: "x" } }),
      // A line the server's DTO would reject forever (poison entry).
      rawEntry({ body: { ...manualBody(), items: [{ menuItemId: "", qty: 1 }] } }),
      rawEntry({ body: { ...manualBody(), items: [{ menuItemId: "i", qty: 0 }] } }),
      rawEntry({ body: { ...manualBody(), items: [{ menuItemId: "i", qty: "2" }] } }),
      rawEntry({ body: { ...manualBody(), items: ["nope"] } }),
      rawEntry({ createdAt: "not a date" }),
      rawEntry({ idempotencyKey: "valid" }),
    ]);

    expect(parseOrderQueue(raw).map((e) => e.idempotencyKey)).toEqual([
      "valid",
    ]);
  });

  it("coerces the fields of a hand-edited entry", () => {
    const raw = envelope([
      rawEntry({
        attempts: "3",
        status: "bogus",
        lastError: 42,
        conflict: "not-a-kind",
      }),
      rawEntry({ idempotencyKey: "negative", attempts: -2 }),
    ]);

    const [entry, negative] = parseOrderQueue(raw);
    expect(entry).toMatchObject({ attempts: 3, status: "queued" });
    expect(entry.lastError).toBeUndefined();
    expect(entry.conflict).toBeUndefined();
    expect(negative.attempts).toBe(0);
  });

  it("keeps a known status, error and conflict", () => {
    const raw = envelope([
      rawEntry({
        status: "failed",
        attempts: 2,
        lastError: "آیتم موجود نیست",
        conflict: "item-unavailable",
      }),
    ]);

    expect(parseOrderQueue(raw)[0]).toMatchObject({
      status: "failed",
      attempts: 2,
      lastError: "آیتم موجود نیست",
      conflict: "item-unavailable",
    });
  });

  it("keeps only the first entry of a duplicated idempotency key", () => {
    const raw = envelope([
      rawEntry({ idempotencyKey: "same", attempts: 1 }),
      rawEntry({ idempotencyKey: "same", attempts: 9 }),
    ]);

    const entries = parseOrderQueue(raw);
    expect(entries).toHaveLength(1);
    expect(entries[0].attempts).toBe(1);
  });
});

describe("pruneQueueEntries", () => {
  const parsed = (entries: unknown[]) => parseOrderQueue(envelope(entries));

  it("drops entries past the retention window and keeps the boundary", () => {
    const entries = parsed([
      rawEntry({
        idempotencyKey: "expired",
        createdAt: isoAt(NOW - ORDER_QUEUE_RETENTION_MS - 1),
      }),
      rawEntry({
        idempotencyKey: "boundary",
        createdAt: isoAt(NOW - ORDER_QUEUE_RETENTION_MS),
      }),
      rawEntry({ idempotencyKey: "fresh", createdAt: isoAt(NOW) }),
    ]);
    expect(entries).toHaveLength(3);

    expect(pruneQueueEntries(entries, NOW).map((e) => e.idempotencyKey)).toEqual(
      ["boundary", "fresh"]
    );
  });

  it("keeps an entry stamped in the future (clock skew)", () => {
    const entries = parsed([
      rawEntry({ createdAt: isoAt(NOW + 60_000) }),
    ]);
    expect(pruneQueueEntries(entries, NOW)).toHaveLength(1);
  });

  it("caps at the newest entries, keeping the replay order", () => {
    const entries = parsed([
      rawEntry({ idempotencyKey: "oldest" }),
      rawEntry({ idempotencyKey: "middle" }),
      rawEntry({ idempotencyKey: "newest" }),
    ]);

    expect(
      pruneQueueEntries(entries, NOW, 2).map((e) => e.idempotencyKey)
    ).toEqual(["middle", "newest"]);
    // The input is never mutated.
    expect(entries).toHaveLength(3);
  });
});

describe("readOrderQueue / writeOrderQueue", () => {
  it("round-trips the versioned envelope", () => {
    const storage = fakeStorage();
    enqueueOrder(
      { kind: "manual", body: manualBody(), idempotencyKey: "k-1" },
      storage
    );

    const stored = JSON.parse(storage.getItem(ORDER_QUEUE_KEY) ?? "null");
    expect(stored.version).toBe(ORDER_QUEUE_VERSION);
    expect(stored.entries).toHaveLength(1);

    const [entry] = readOrderQueue(storage);
    expect(entry).toMatchObject({ idempotencyKey: "k-1", kind: "manual" });
  });

  it("prunes expired entries on read without rewriting storage", () => {
    const storage = fakeStorage({
      [ORDER_QUEUE_KEY]: envelope([
        rawEntry({ idempotencyKey: "old", createdAt: isoAt(NOW - ORDER_QUEUE_RETENTION_MS - 1) }),
        rawEntry({ idempotencyKey: "fresh", createdAt: isoAt(NOW) }),
      ]),
    });

    expect(readOrderQueue(storage, NOW).map((e) => e.idempotencyKey)).toEqual([
      "fresh",
    ]);
    expect(JSON.parse(storage.getItem(ORDER_QUEUE_KEY) ?? "null").entries).toHaveLength(2);
  });

  it("drops the expired entries on the next write", () => {
    const storage = fakeStorage({
      [ORDER_QUEUE_KEY]: envelope([
        rawEntry({
          idempotencyKey: "old",
          createdAt: msAgo(ORDER_QUEUE_RETENTION_MS + 1000),
        }),
      ]),
    });

    enqueueOrder({ kind: "public", body: publicBody() }, storage);

    const stored = JSON.parse(storage.getItem(ORDER_QUEUE_KEY) ?? "null");
    expect(stored.entries.map((e: { idempotencyKey: string }) => e.idempotencyKey)).not.toContain(
      "old"
    );
  });

  it("reports a storage failure instead of throwing", () => {
    const storage = fullStorage();
    expect(writeOrderQueue([], storage)).toBe(false);
    expect(() => enqueueOrder({ kind: "manual", body: manualBody() }, storage)).not.toThrow();
  });

  it("reads an empty queue when storage itself throws", () => {
    const blocked = {
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {
        throw new Error("SecurityError");
      },
      removeItem: () => {
        throw new Error("SecurityError");
      },
    };

    expect(readOrderQueue(blocked)).toEqual([]);
    expect(writeOrderQueue([], blocked)).toBe(false);
    expect(clearOrderQueue(blocked)).toBe(false);
  });

  it("is safe without a window (SSR) and with a blocked localStorage", () => {
    expect(readOrderQueue()).toEqual([]);
    expect(writeOrderQueue([])).toBe(false);

    vi.stubGlobal("window", {
      get localStorage(): Storage {
        throw new Error("blocked");
      },
    });
    expect(readOrderQueue()).toEqual([]);
    expect(writeOrderQueue([])).toBe(false);
  });
});

describe("enqueueOrder", () => {
  it("stores a manual and a public body, each with its own key", () => {
    const storage = fakeStorage();
    const manual = enqueueOrder(
      { kind: "manual", body: manualBody(), idempotencyKey: "manual-1" },
      storage
    );
    const pub = enqueueOrder({ kind: "public", body: publicBody() }, storage);

    expect(manual).toMatchObject({ deduped: false, persisted: true });
    expect(manual.dropped).toBeUndefined();
    expect(pub.persisted).toBe(true);
    expect(pub.entry.idempotencyKey).toMatch(UUID_RE);

    const entries = readOrderQueue(storage);
    expect(entries.map((e) => e.kind)).toEqual(["manual", "public"]);
    expect(entries[0].status).toBe("queued");
    expect(entries[0].attempts).toBe(0);
    expect(Number.isFinite(Date.parse(entries[0].createdAt))).toBe(true);
  });

  it("dedupes by idempotency key and keeps the first body", () => {
    const storage = fakeStorage();
    enqueueOrder(
      { kind: "manual", body: manualBody(), idempotencyKey: "same" },
      storage
    );
    const second = enqueueOrder(
      {
        kind: "manual",
        body: manualBody({ customerName: "رضا" }),
        idempotencyKey: "same",
      },
      storage
    );

    expect(second.deduped).toBe(true);
    expect(second.entry.body.customerName).toBe("علی");
    expect(readOrderQueue(storage)).toHaveLength(1);
  });

  it("keeps two identical bodies under distinct keys as two orders", () => {
    const storage = fakeStorage();
    const first = enqueueOrder({ kind: "manual", body: manualBody() }, storage);
    const second = enqueueOrder({ kind: "manual", body: manualBody() }, storage);

    expect(second.deduped).toBe(false);
    expect(second.entry.idempotencyKey).not.toBe(first.entry.idempotencyKey);
    expect(readOrderQueue(storage)).toHaveLength(2);
  });

  it("lets a synced order be placed again", () => {
    const storage = fakeStorage();
    const first = enqueueOrder({ kind: "manual", body: manualBody() }, storage);
    markQueueEntrySynced(first.entry.idempotencyKey, storage);

    const second = enqueueOrder({ kind: "manual", body: manualBody() }, storage);
    expect(second.deduped).toBe(false);
    expect(second.entry.idempotencyKey).not.toBe(first.entry.idempotencyKey);
    expect(readOrderQueue(storage)).toHaveLength(2);
  });

  it("still hands the entry back when storage refuses the write", () => {
    const result = enqueueOrder(
      { kind: "manual", body: manualBody() },
      fullStorage()
    );

    expect(result.persisted).toBe(false);
    expect(result.entry.idempotencyKey).toMatch(UUID_RE);
  });

  it("caps the queue at the newest entries", () => {
    const storage = fakeStorage();
    for (let i = 0; i <= ORDER_QUEUE_MAX_ENTRIES; i += 1) {
      enqueueOrder(
        { kind: "manual", body: manualBody({ customerName: `مشتری ${i}` }) },
        storage
      );
    }

    const entries = readOrderQueue(storage);
    expect(entries).toHaveLength(ORDER_QUEUE_MAX_ENTRIES);
    // The oldest one was evicted, the replay order of the rest is untouched.
    expect(entries[0].body.customerName).toBe("مشتری 1");
  });

  it("evicts synced history before a pending order and reports it", () => {
    const storage = fakeStorage();
    for (let i = 0; i < ORDER_QUEUE_MAX_ENTRIES; i += 1) {
      enqueueOrder(
        { kind: "manual", body: manualBody({ customerName: `مشتری ${i}` }) },
        storage
      );
    }
    const synced = readOrderQueue(storage)[0];
    markQueueEntrySynced(synced.idempotencyKey, storage);

    const result = enqueueOrder({ kind: "public", body: publicBody() }, storage);

    expect(result.dropped?.map((e) => e.idempotencyKey)).toEqual([
      synced.idempotencyKey,
    ]);
    const entries = readOrderQueue(storage);
    expect(entries).toHaveLength(ORDER_QUEUE_MAX_ENTRIES);
    expect(
      entries.some((e) => e.idempotencyKey === synced.idempotencyKey)
    ).toBe(false);
    // Not one pending order was lost.
    expect(entries.every((e) => e.status !== "synced")).toBe(true);
  });

  it("reports the oldest pending order when every slot is pending", () => {
    const storage = fakeStorage();
    for (let i = 0; i < ORDER_QUEUE_MAX_ENTRIES; i += 1) {
      enqueueOrder(
        { kind: "manual", body: manualBody({ customerName: `مشتری ${i}` }) },
        storage
      );
    }
    const oldest = readOrderQueue(storage)[0];

    const result = enqueueOrder({ kind: "public", body: publicBody() }, storage);

    expect(result.dropped?.map((e) => e.idempotencyKey)).toEqual([
      oldest.idempotencyKey,
    ]);
    expect(readOrderQueue(storage)).toHaveLength(ORDER_QUEUE_MAX_ENTRIES);
  });
});

describe("queue entry lifecycle", () => {
  it("marks an entry synced and counts the attempt", () => {
    const storage = fakeStorage();
    const { entry } = enqueueOrder({ kind: "public", body: publicBody() }, storage);

    expect(markQueueEntrySynced(entry.idempotencyKey, storage)).toBe(true);

    const stored = getQueueEntry(entry.idempotencyKey, storage);
    expect(stored).toMatchObject({ status: "synced", attempts: 1 });
    expect(pendingQueueEntries(storage)).toEqual([]);
  });

  it("marks an entry failed with its error and conflict", () => {
    const storage = fakeStorage();
    const { entry } = enqueueOrder({ kind: "manual", body: manualBody() }, storage);

    expect(
      markQueueEntryFailed(
        entry.idempotencyKey,
        { lastError: "قیمت تغییر کرده", conflict: "price-conflict" },
        storage
      )
    ).toBe(true);

    expect(getQueueEntry(entry.idempotencyKey, storage)).toMatchObject({
      status: "failed",
      attempts: 1,
      lastError: "قیمت تغییر کرده",
      conflict: "price-conflict",
    });
    expect(pendingQueueEntries(storage)).toHaveLength(1);
  });

  it("replaces the previous failure instead of keeping a stale conflict", () => {
    const storage = fakeStorage();
    const { entry } = enqueueOrder({ kind: "manual", body: manualBody() }, storage);
    markQueueEntryFailed(
      entry.idempotencyKey,
      { lastError: "آیتم موجود نیست", conflict: "item-unavailable" },
      storage
    );

    markQueueEntryFailed(entry.idempotencyKey, { lastError: "شبکه قطع است" }, storage);

    const stored = getQueueEntry(entry.idempotencyKey, storage);
    expect(stored).toMatchObject({ attempts: 2, lastError: "شبکه قطع است" });
    expect(stored?.conflict).toBeUndefined();
  });

  it("clears the failure fields when the retry finally succeeds", () => {
    const storage = fakeStorage();
    const { entry } = enqueueOrder({ kind: "manual", body: manualBody() }, storage);
    markQueueEntryFailed(
      entry.idempotencyKey,
      { lastError: "قیمت تغییر کرده", conflict: "price-conflict" },
      storage
    );

    expect(markQueueEntrySynced(entry.idempotencyKey, storage)).toBe(true);

    const stored = getQueueEntry(entry.idempotencyKey, storage);
    expect(stored).toMatchObject({ status: "synced", attempts: 2 });
    expect(stored?.lastError).toBeUndefined();
    expect(stored?.conflict).toBeUndefined();
  });

  it("reads an unknown key as null", () => {
    const storage = fakeStorage();
    enqueueOrder({ kind: "manual", body: manualBody() }, storage);
    expect(getQueueEntry("missing", storage)).toBeNull();
    // No storage at all (SSR / blocked) is the same empty read.
    expect(getQueueEntry("missing")).toBeNull();
  });

  it("answers false for an unknown key and does not write", () => {
    const storage = fakeStorage();
    expect(markQueueEntrySynced("missing", storage)).toBe(false);
    expect(markQueueEntryFailed("missing", {}, storage)).toBe(false);
    expect(removeQueueEntry("missing", storage)).toBe(false);
    expect(storage.getItem(ORDER_QUEUE_KEY)).toBeNull();
  });

  it("reports a failed write while the stored entry survives", () => {
    const storage = fakeStorage();
    const { entry } = enqueueOrder({ kind: "manual", body: manualBody() }, storage);
    const readOnly = {
      ...storage,
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    };

    expect(markQueueEntryFailed(entry.idempotencyKey, {}, readOnly)).toBe(false);
    expect(getQueueEntry(entry.idempotencyKey, storage)?.status).toBe("queued");
  });

  it("removes one entry and clears the queue", () => {
    const storage = fakeStorage();
    const first = enqueueOrder({ kind: "manual", body: manualBody() }, storage);
    enqueueOrder({ kind: "public", body: publicBody() }, storage);

    expect(removeQueueEntry(first.entry.idempotencyKey, storage)).toBe(true);
    expect(readOrderQueue(storage)).toHaveLength(1);

    expect(clearOrderQueue(storage)).toBe(true);
    expect(storage.getItem(ORDER_QUEUE_KEY)).toBeNull();
    expect(readOrderQueue(storage)).toEqual([]);
  });
});

describe("newIdempotencyKey", () => {
  it("uses crypto.randomUUID when the context has it", () => {
    vi.stubGlobal("crypto", { randomUUID: () => "fixed-uuid" });
    expect(newIdempotencyKey()).toBe("fixed-uuid");
  });

  it("falls back to a unique key on plain HTTP", () => {
    // `crypto.randomUUID` only exists in a secure context.
    vi.stubGlobal("crypto", {});

    const first = newIdempotencyKey();
    const second = newIdempotencyKey();
    expect(first).toMatch(/^order-/);
    expect(second).not.toBe(first);
  });
});

describe("classifyReplayError", () => {
  it("treats a request that never got a response as transient", () => {
    expect(classifyReplayError({})).toBe("transient");
    expect(classifyReplayError({ message: "Network Error" })).toBe("transient");
    // 0 is the network convention for "no response"; NaN is not a status.
    expect(classifyReplayError({ status: 0 })).toBe("transient");
    expect(classifyReplayError({ status: Number.NaN })).toBe("transient");
  });

  it("retries server failures and timeouts", () => {
    for (const status of [408, 500, 502, 503, 504]) {
      expect(classifyReplayError({ status })).toBe("transient");
    }
  });

  it("backs off on throttling", () => {
    expect(classifyReplayError({ status: 429 })).toBe("throttled");
  });

  it("asks for a re-authentication on 401/403", () => {
    expect(classifyReplayError({ status: 401 })).toBe("auth");
    expect(classifyReplayError({ status: 403 })).toBe("auth");
  });

  it("resolves the item on a 404", () => {
    expect(classifyReplayError({ status: 404 })).toBe("item-unavailable");
  });

  it("maps every known server code", () => {
    for (const [code, kind] of Object.entries(REPLAY_CODE_KINDS)) {
      expect(classifyReplayError({ status: 400, code })).toBe(kind);
    }
  });

  it("recognises a price mismatch by every marker", () => {
    for (const marker of PRICE_CONFLICT_MARKERS) {
      expect(classifyReplayError({ status: 400, message: `خطا: ${marker}` })).toBe(
        "price-conflict"
      );
    }
    expect(
      classifyReplayError({ status: 409, code: "order.price_changed" })
    ).toBe("price-conflict");
  });

  it("recognises an unavailable item by its message markers", () => {
    for (const marker of ITEM_UNAVAILABLE_MARKERS) {
      expect(
        classifyReplayError({ status: 400, message: `خطا: ${marker}` })
      ).toBe("item-unavailable");
    }
    // The backend's actual wording for the 400 order.item_unavailable.
    expect(
      classifyReplayError({
        status: 400,
        message: "این آیتم در حال حاضر قابل سفارش نیست.",
      })
    ).toBe("item-unavailable");
  });

  it("leaves any other 4xx to the cashier", () => {
    expect(classifyReplayError({ status: 400 })).toBe("rejected");
    expect(classifyReplayError({ status: 409, code: "order.duplicate" })).toBe(
      "rejected"
    );
    expect(classifyReplayError({ status: 422 })).toBe("rejected");
  });

  it("never lets a code override auth, throttling or a server failure", () => {
    expect(
      classifyReplayError({ status: 401, code: "order.item_unavailable" })
    ).toBe("auth");
    expect(
      classifyReplayError({ status: 429, code: "order.item_unavailable" })
    ).toBe("throttled");
    expect(
      classifyReplayError({ status: 500, code: "order.item_unavailable" })
    ).toBe("transient");
  });
});

describe("REPLAY_POLICIES", () => {
  it("covers every kind and retries only what time can fix", () => {
    for (const [kind, policy] of Object.entries(REPLAY_POLICIES)) {
      const retries = kind === "transient" || kind === "throttled";
      expect(policy.retry).toBe(retries);
    }
  });

  it("lets the server win a price conflict and warns on an unavailable item", () => {
    expect(REPLAY_POLICIES.transient).toEqual({ action: "retry", retry: true });
    expect(REPLAY_POLICIES.throttled).toEqual({ action: "backoff", retry: true });
    expect(REPLAY_POLICIES.auth.action).toBe("reauth");
    expect(REPLAY_POLICIES["item-unavailable"].action).toBe("resolve-item");
    expect(REPLAY_POLICIES["price-conflict"].action).toBe("resolve-price");
    expect(REPLAY_POLICIES.rejected.action).toBe("manual");
  });
});
