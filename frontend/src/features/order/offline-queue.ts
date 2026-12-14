import type {
  CreateManualOrderBody,
  CreatePublicOrderBody,
} from "@/store/order/action";

/**
 * Durable offline order queue and its replay-error policy (#289, slice A of #212).
 *
 * The queue keeps orders that could not reach the server in `localStorage`,
 * behind a versioned envelope, so a reload or a browser restart never loses a
 * cashier's order. Every entry carries a client-generated idempotency key: a
 * replay after a crash may reach the server twice, and the key is what will let
 * the server answer the first attempt instead of writing a second order once
 * slice B (#290) puts it on the wire. Until then the key is local bookkeeping
 * only: the order DTOs do not accept it (`forbidNonWhitelisted` would 400), so
 * slice C must keep it out of the request body and use it just to identify an
 * entry.
 *
 * Both halves are PURE OR STORAGE-INJECTED: no React, no Redux, no axios and no
 * `window` at module scope. Every entry point takes an optional `Storage`-like
 * object (defaulting to `window.localStorage`, guarded for SSR) and every read
 * coerces its payload, so a hand-edited or half-written entry can never throw
 * into the checkout. `offline-queue.spec.ts` pins the semantics in a Node
 * environment.
 */

/** Namespaced key; the queue is its own durable storage, not redux-persist. */
export const ORDER_QUEUE_KEY = "avyd:order-queue";

/** Envelope version. A payload of another version is never guessed at. */
export const ORDER_QUEUE_VERSION = 1;

/**
 * How long an entry survives, synced or not. A week is already generous: a
 * replayed order prices from the server's current catalog, and an order the
 * customer has long forgotten must not reappear at the counter.
 */
export const ORDER_QUEUE_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Hard cap, so the queue can never fill localStorage. Synced history is
 * evicted first and only then the oldest pending order, which is reported to
 * the caller (`capQueueEntries`).
 */
export const ORDER_QUEUE_MAX_ENTRIES = 50;

// ---------------------------------------------------------------------------
// Replay-error classification
// ---------------------------------------------------------------------------

/**
 * How a replay failure has to be resolved. The six names are the answers the
 * queue can act on, not HTTP statuses: a 404 and a menu item that vanished are
 * the same decision.
 */
export type ReplayErrorKind =
  | "transient" // no answer, timeout or 5xx: retry
  | "throttled" // 429: retry, but at the poller's ceiling
  | "auth" // 401/403: sign in again before anything else
  | "item-unavailable" // 404 or a matching message: a menu item is gone
  | "price-conflict" // the server's price differs: it wins
  | "rejected"; // any other 4xx: a human decides

/** What the replay does with an entry once its failure is classified. */
export type ReplayAction =
  | "retry"
  | "backoff"
  | "reauth"
  | "resolve-item"
  | "resolve-price"
  | "manual";

export interface ReplayPolicy {
  /** The next step for the entry. */
  action: ReplayAction;
  /** May the queue retry it on its own (is time the fix)? */
  retry: boolean;
}

/**
 * The resolution policy per kind, as data:
 * - transient and throttled retry themselves (throttled backs off harder,
 *   mirroring the pollers' `isThrottled` rule);
 * - auth waits for a new session, never a blind retry;
 * - an unavailable item is a warning for the user to fix the order;
 * - a price conflict is resolved in the server's favour: the server priced the
 *   order from the stored catalog, so the stale client total is the wrong one;
 * - anything else needs the cashier.
 */
export const REPLAY_POLICIES: Record<ReplayErrorKind, ReplayPolicy> = {
  transient: { action: "retry", retry: true },
  throttled: { action: "backoff", retry: true },
  auth: { action: "reauth", retry: false },
  "item-unavailable": { action: "resolve-item", retry: false },
  "price-conflict": { action: "resolve-price", retry: false },
  rejected: { action: "manual", retry: false },
};

/**
 * Error codes that name their cause, mapped to the kind they resolve to.
 *
 * This is a best-effort override, not a promise about the server: the envelope
 * carries domain errors as translated Persian text, so a `code` only exists
 * when the caller reads one out of `errors[]` (field validation) or the wire
 * grows one. `order.item_unavailable` is a 400, so without a code it reads as
 * `rejected` (a human decides) until the wire adds one - the message markers
 * below cover the wording that exists today. Names mirror the backend catalog
 * (`backend/src/i18n/fa/order.json`); an unknown code falls through to the
 * status rules.
 */
export const REPLAY_CODE_KINDS: Record<string, ReplayErrorKind> = {
  "order.item_unavailable": "item-unavailable",
  "order.item_not_found": "item-unavailable",
  "order.menu_not_found": "item-unavailable",
  "order.insufficient_stock": "rejected",
};

/**
 * Fragments of a code or message that mean "the price moved". Matched
 * case-insensitively on any 4xx the code table did not claim, so a new price
 * code does not require editing this module. The Persian fragment is the
 * wording the envelope actually delivers today.
 */
export const PRICE_CONFLICT_MARKERS = ["price", "قیمت"] as const;

/**
 * Fragments of a code or message that name an unavailable item. The envelope
 * delivers domain errors as translated Persian text, not a machine-readable
 * code, so `order.item_unavailable` (a 400) is only recognisable by the
 * backend's own wording (`backend/src/i18n/fa/order.json`) until the wire adds
 * a code. A reworded message falls back to `rejected`, which is safe: a human
 * decides.
 */
export const ITEM_UNAVAILABLE_MARKERS = [
  "قابل سفارش نیست",
  "item_unavailable",
] as const;

/** What a rejected replay request can tell the classifier. */
export interface ReplayErrorInput {
  /** HTTP status; absent when the request never reached the server. */
  status?: number;
  /** Server error code, e.g. `order.item_unavailable`. */
  code?: string;
  /** Server message, used only to spot a price mismatch. */
  message?: string;
}

/**
 * Map one rejected replay onto the way it has to be resolved.
 *
 * Status first - a dead session or a throttled server outranks any code - then
 * the known error codes, then 404, then the price/item message markers. Pure:
 * the caller extracts `status`/`code`/`message` from whatever the thunk
 * rejected with.
 */
export function classifyReplayError(
  input: ReplayErrorInput = {}
): ReplayErrorKind {
  // A missing, zero or non-finite status is the network convention for "no
  // response arrived" (offline, DNS, CORS, or a timeout before the headers).
  const status =
    typeof input.status === "number" &&
    Number.isFinite(input.status) &&
    input.status > 0
      ? input.status
      : undefined;

  if (status === undefined) return "transient";
  if (status === 408 || status >= 500) return "transient";
  if (status === 429) return "throttled";
  if (status === 401 || status === 403) return "auth";

  const code = (input.code ?? "").trim();
  const byCode = REPLAY_CODE_KINDS[code];
  if (byCode) return byCode;

  // The menu or one of the items is gone; only editing the order helps.
  if (status === 404) return "item-unavailable";

  if (status >= 400) {
    const text = `${code} ${input.message ?? ""}`.toLowerCase();
    if (PRICE_CONFLICT_MARKERS.some((marker) => text.includes(marker))) {
      return "price-conflict";
    }
    if (
      ITEM_UNAVAILABLE_MARKERS.some((marker) =>
        text.includes(marker.toLowerCase())
      )
    ) {
      return "item-unavailable";
    }
    return "rejected";
  }
  return "rejected";
}

// ---------------------------------------------------------------------------
// Queue entries
// ---------------------------------------------------------------------------

export type OrderQueueKind = "manual" | "public";

export type OrderQueueStatus = "queued" | "synced" | "failed";

/** Fields every queued entry carries, whatever order body it holds. */
export interface OrderQueueEntryBase {
  /**
   * Client-generated replay key. Local identity only for now: the server does
   * not dedupe on it yet (#290), and it is never sent inside the order body.
   */
  idempotencyKey: string;
  /** ISO 8601. Anchors the retention window. */
  createdAt: string;
  /** Settled replay attempts (successes and failures). */
  attempts: number;
  status: OrderQueueStatus;
  /** Persian, display-ready reason of the last failure. */
  lastError?: string;
  /** The policy bucket of the last failure, from {@link classifyReplayError}. */
  conflict?: ReplayErrorKind;
}

/**
 * One queued order. `kind` says which body it carries, so a manual (cashier)
 * order and a public (customer) order replay through their own thunk without
 * ever being confused for one another.
 */
export type OrderQueueEntry =
  | (OrderQueueEntryBase & { kind: "manual"; body: CreateManualOrderBody })
  | (OrderQueueEntryBase & { kind: "public"; body: CreatePublicOrderBody });

/** The slice of `Storage` the queue uses; the spec passes a plain object. */
export type QueueStorage = Pick<
  Storage,
  "getItem" | "setItem" | "removeItem"
>;

export type EnqueueOrderInput =
  | {
      kind: "manual";
      body: CreateManualOrderBody;
      /** Pre-generated replay key; a fresh one when omitted. */
      idempotencyKey?: string;
      /** ISO 8601, for tests and migrations; now when omitted. */
      createdAt?: string;
    }
  | {
      kind: "public";
      body: CreatePublicOrderBody;
      idempotencyKey?: string;
      createdAt?: string;
    };

export interface EnqueueOrderResult {
  entry: OrderQueueEntry;
  /** An entry with the same idempotency key was already stored. */
  deduped: boolean;
  /** `false` when storage refused the write; `entry` then lives only in memory. */
  persisted: boolean;
  /**
   * Entries the cap had to evict to store this one, in eviction order. Present
   * only when something was dropped (and only when the write succeeded), so
   * slice C can warn instead of losing an order silently.
   */
  dropped?: OrderQueueEntry[];
}

export interface QueueFailure {
  /** Persian, display-ready message of the failed attempt. */
  lastError?: string;
  /** The policy bucket, from {@link classifyReplayError}. */
  conflict?: ReplayErrorKind;
}

// ---------------------------------------------------------------------------
// Coercion
// ---------------------------------------------------------------------------

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function asOptionalString(value: unknown): string | undefined {
  const text = asString(value).trim();
  return text || undefined;
}

function asFiniteNumber(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Unknown statuses read as `queued`: a replay is safe for an entry that may
 * already have been sent because the idempotency key makes it a no-op.
 */
function asStatus(value: unknown): OrderQueueStatus {
  return value === "synced" || value === "failed" ? value : "queued";
}

function isReplayErrorKind(value: unknown): value is ReplayErrorKind {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(REPLAY_POLICIES, value)
  );
}

/**
 * Can this order line be replayed? The server's DTO rejects an empty
 * `menuItemId` or a non-positive, non-numeric quantity with a 400, so an entry
 * holding one would fail forever; such an entry is dropped on read instead.
 */
function isReplayableLine(value: unknown): boolean {
  if (!isPlainObject(value)) return false;
  const menuItemId = value.menuItemId;
  if (typeof menuItemId !== "string" || !menuItemId.trim()) return false;
  const qty = value.qty;
  return typeof qty === "number" && Number.isFinite(qty) && qty > 0;
}

/**
 * Coerce one raw stored entry. Rejected when it could not be replayed at all:
 * no key, an unknown kind, a body that is not an object with at least one
 * valid line, or a date retention cannot reason about. Every other field is
 * coerced.
 */
function toQueueEntry(value: unknown): OrderQueueEntry | null {
  if (!isPlainObject(value)) return null;

  const idempotencyKey = asString(value.idempotencyKey).trim();
  if (!idempotencyKey) return null;

  const kind = value.kind;
  if (kind !== "manual" && kind !== "public") return null;

  // A body without replayable lines can never succeed: the server would
  // answer 400 forever, so it is dropped here instead of becoming a poison
  // entry.
  const body = value.body;
  if (!isPlainObject(body)) return null;
  const items = body.items;
  if (!Array.isArray(items) || items.length === 0) return null;
  if (!items.every(isReplayableLine)) return null;

  const createdAt = asString(value.createdAt);
  if (!Number.isFinite(Date.parse(createdAt))) return null;

  const base: OrderQueueEntryBase = {
    idempotencyKey,
    createdAt,
    attempts: Math.max(0, Math.trunc(asFiniteNumber(value.attempts))),
    status: asStatus(value.status),
  };
  const lastError = asOptionalString(value.lastError);
  if (lastError) base.lastError = lastError;
  if (isReplayErrorKind(value.conflict)) base.conflict = value.conflict;

  return kind === "manual"
    ? { ...base, kind: "manual", body: body as unknown as CreateManualOrderBody }
    : { ...base, kind: "public", body: body as unknown as CreatePublicOrderBody };
}

// ---------------------------------------------------------------------------
// Reading and writing
// ---------------------------------------------------------------------------

/**
 * Parse a stored payload into the queue, oldest first. Pure: no storage
 * access, so it is tested directly. A missing key, malformed JSON, a non-object
 * payload, another envelope version and a non-array `entries` all read as "no
 * queue"; invalid entries are dropped and a duplicated idempotency key keeps
 * its first occurrence.
 */
export function parseOrderQueue(raw: string | null): OrderQueueEntry[] {
  if (!raw) return [];

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isPlainObject(parsed)) return [];
    // A future version may change the entry shape; guessing at it is worse
    // than reading "nothing queued" (the next write starts a fresh v1 list).
    if (parsed.version !== ORDER_QUEUE_VERSION) return [];
    if (!Array.isArray(parsed.entries)) return [];

    const entries: OrderQueueEntry[] = [];
    const seen = new Set<string>();
    for (const value of parsed.entries) {
      const entry = toQueueEntry(value);
      if (!entry || seen.has(entry.idempotencyKey)) continue;
      seen.add(entry.idempotencyKey);
      entries.push(entry);
    }
    return entries;
  } catch {
    return [];
  }
}

interface CappedQueue {
  kept: OrderQueueEntry[];
  /** Evicted entries, in eviction order. */
  dropped: OrderQueueEntry[];
}

/**
 * Bound the queue to `maxEntries`, evicting synced history first (oldest
 * first) and only then the oldest pending orders, so a burst of history can
 * never push out an order that still has to reach the server. The kept entries
 * keep their replay order and `dropped` reports exactly what was lost.
 */
function capQueueEntries(
  entries: readonly OrderQueueEntry[],
  maxEntries: number = ORDER_QUEUE_MAX_ENTRIES
): CappedQueue {
  if (maxEntries <= 0) return { kept: [], dropped: [...entries] };

  const overflow = entries.length - maxEntries;
  if (overflow <= 0) return { kept: [...entries], dropped: [] };

  const droppedIndexes = new Set<number>();
  for (
    let index = 0;
    index < entries.length && droppedIndexes.size < overflow;
    index += 1
  ) {
    if (entries[index].status === "synced") droppedIndexes.add(index);
  }
  for (
    let index = 0;
    index < entries.length && droppedIndexes.size < overflow;
    index += 1
  ) {
    if (!droppedIndexes.has(index)) droppedIndexes.add(index);
  }

  const kept: OrderQueueEntry[] = [];
  const dropped: OrderQueueEntry[] = [];
  entries.forEach((entry, index) => {
    if (droppedIndexes.has(index)) dropped.push(entry);
    else kept.push(entry);
  });
  return { kept, dropped };
}

/**
 * Drop entries past {@link ORDER_QUEUE_RETENTION_MS}, then cap at the newest
 * `maxEntries` (synced history first, see {@link capQueueEntries}). The
 * boundary is inclusive (exactly at the window is kept, matching
 * `pruneMenuCache`), a future `createdAt` from clock skew is kept, and the
 * input is never mutated.
 */
export function pruneQueueEntries(
  entries: readonly OrderQueueEntry[],
  now: number = Date.now(),
  maxEntries: number = ORDER_QUEUE_MAX_ENTRIES
): OrderQueueEntry[] {
  const fresh = entries.filter((entry) => {
    const createdAt = Date.parse(entry.createdAt);
    // Unparseable dates cannot be reasoned about; coercion already drops them
    // and this is the belt for a hand-built entry.
    return (
      Number.isFinite(createdAt) &&
      now - createdAt <= ORDER_QUEUE_RETENTION_MS
    );
  });
  return capQueueEntries(fresh, maxEntries).kept;
}

/**
 * The real storage, or `null` on the server / when the browser blocks it.
 * `window.localStorage` itself throws in private mode on some browsers, so
 * even the property access is guarded.
 */
function resolveStorage(storage?: QueueStorage): QueueStorage | null {
  if (storage) return storage;
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * The stored queue, oldest first, with expired entries already dropped.
 * A missing key, malformed JSON, an unknown version and a throwing storage all
 * read as "nothing queued" instead of breaking the caller. `now` is a
 * parameter so the spec can pin the retention boundary.
 */
export function readOrderQueue(
  storage?: QueueStorage,
  now: number = Date.now()
): OrderQueueEntry[] {
  const store = resolveStorage(storage);
  if (!store) return [];
  try {
    return pruneQueueEntries(
      parseOrderQueue(store.getItem(ORDER_QUEUE_KEY)),
      now
    );
  } catch {
    return [];
  }
}

/**
 * Persist the queue behind the versioned envelope, capped at
 * {@link ORDER_QUEUE_MAX_ENTRIES} (oldest evicted first). Age is not checked
 * here: every caller just read through {@link readOrderQueue}, and a read is
 * what prunes. Returns `false` instead of throwing when storage is full or
 * blocked.
 */
export function writeOrderQueue(
  entries: readonly OrderQueueEntry[],
  storage?: QueueStorage
): boolean {
  const store = resolveStorage(storage);
  if (!store) return false;
  try {
    store.setItem(
      ORDER_QUEUE_KEY,
      JSON.stringify({
        version: ORDER_QUEUE_VERSION,
        entries: capQueueEntries(entries).kept,
      })
    );
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Mutations
// ---------------------------------------------------------------------------

function isValidDate(value: string): boolean {
  return value !== "" && Number.isFinite(Date.parse(value));
}

function entryFromInput(
  input: EnqueueOrderInput,
  idempotencyKey: string,
  createdAt: string
): OrderQueueEntry {
  const base: OrderQueueEntryBase = {
    idempotencyKey,
    createdAt,
    attempts: 0,
    status: "queued",
  };
  return input.kind === "manual"
    ? { ...base, kind: "manual", body: input.body }
    : { ...base, kind: "public", body: input.body };
}

/**
 * Queue one order for replay.
 *
 * Dedupe is by idempotency key only: the key is the identity of one logical
 * order, so a retry - or a double-click that reuses the key - cannot queue the
 * order twice. Two enqueues without a shared key are two orders, even with
 * identical bodies; a caller that wants to collapse a double-click passes one
 * key for both.
 *
 * The entry is returned even when storage refuses the write
 * (`persisted: false`), so the caller can warn the user and keep the key.
 */
export function enqueueOrder(
  input: EnqueueOrderInput,
  storage?: QueueStorage
): EnqueueOrderResult {
  const entries = readOrderQueue(storage);
  const requestedKey = input.idempotencyKey?.trim() ?? "";
  const idempotencyKey = requestedKey || newIdempotencyKey();

  const existing = entries.find(
    (entry) => entry.idempotencyKey === idempotencyKey
  );
  if (existing) return { entry: existing, deduped: true, persisted: true };

  const requestedDate = input.createdAt?.trim() ?? "";
  const createdAt = isValidDate(requestedDate)
    ? requestedDate
    : new Date().toISOString();

  const entry = entryFromInput(input, idempotencyKey, createdAt);
  const { kept, dropped } = capQueueEntries([...entries, entry]);
  const persisted = writeOrderQueue(kept, storage);
  return {
    entry,
    deduped: false,
    persisted,
    ...(persisted && dropped.length > 0 ? { dropped } : {}),
  };
}

/** One stored entry by key, or `null`. */
export function getQueueEntry(
  idempotencyKey: string,
  storage?: QueueStorage
): OrderQueueEntry | null {
  return (
    readOrderQueue(storage).find(
      (entry) => entry.idempotencyKey === idempotencyKey
    ) ?? null
  );
}

/**
 * Entries still waiting for a replay, oldest first: `queued` and `failed`
 * (failed needs a decision, but it is not done). `synced` is history.
 */
export function pendingQueueEntries(
  storage?: QueueStorage
): OrderQueueEntry[] {
  return readOrderQueue(storage).filter((entry) => entry.status !== "synced");
}

/**
 * Rebuild an entry with patched shared fields, keeping its kind and body.
 * Cleared optionals are removed rather than stored as `undefined`.
 */
function withBase(
  entry: OrderQueueEntry,
  patch: Partial<OrderQueueEntryBase>
): OrderQueueEntry {
  const base: OrderQueueEntryBase = {
    idempotencyKey: entry.idempotencyKey,
    createdAt: entry.createdAt,
    attempts: entry.attempts,
    status: entry.status,
    lastError: entry.lastError,
    conflict: entry.conflict,
    ...patch,
  };
  if (base.lastError === undefined) delete base.lastError;
  if (base.conflict === undefined) delete base.conflict;

  return entry.kind === "manual"
    ? { ...base, kind: "manual", body: entry.body }
    : { ...base, kind: "public", body: entry.body };
}

function updateQueueEntry(
  idempotencyKey: string,
  storage: QueueStorage | undefined,
  update: (entry: OrderQueueEntry) => OrderQueueEntry
): boolean {
  const entries = readOrderQueue(storage);
  const index = entries.findIndex(
    (entry) => entry.idempotencyKey === idempotencyKey
  );
  if (index === -1) return false;

  const next = [...entries];
  next[index] = update(entries[index]);
  return writeOrderQueue(next, storage);
}

/**
 * Record a successful replay: the entry becomes history (kept for dedupe and
 * until the retention window ends) and the attempt counts. `false` when the
 * key is unknown or storage refused the write.
 */
export function markQueueEntrySynced(
  idempotencyKey: string,
  storage?: QueueStorage
): boolean {
  return updateQueueEntry(idempotencyKey, storage, (entry) =>
    withBase(entry, {
      status: "synced",
      attempts: entry.attempts + 1,
      lastError: undefined,
      conflict: undefined,
    })
  );
}

/**
 * Record a failed replay: one more attempt, the latest error and the policy
 * bucket that resolves it. The previous failure is replaced, never merged - a
 * stale price conflict must not outlive the network error that followed it.
 */
export function markQueueEntryFailed(
  idempotencyKey: string,
  failure: QueueFailure = {},
  storage?: QueueStorage
): boolean {
  const lastError = failure.lastError?.trim() || undefined;
  return updateQueueEntry(idempotencyKey, storage, (entry) =>
    withBase(entry, {
      status: "failed",
      attempts: entry.attempts + 1,
      lastError,
      conflict: failure.conflict,
    })
  );
}

/** Forget one entry (synced history, or one the user discarded). */
export function removeQueueEntry(
  idempotencyKey: string,
  storage?: QueueStorage
): boolean {
  const entries = readOrderQueue(storage);
  const next = entries.filter(
    (entry) => entry.idempotencyKey !== idempotencyKey
  );
  if (next.length === entries.length) return false;
  return writeOrderQueue(next, storage);
}

/** Drop the whole queue. `false` when storage is unavailable or refuses. */
export function clearOrderQueue(storage?: QueueStorage): boolean {
  const store = resolveStorage(storage);
  if (!store) return false;
  try {
    store.removeItem(ORDER_QUEUE_KEY);
    return true;
  } catch {
    return false;
  }
}

/**
 * A replay key for one order attempt. `crypto.randomUUID` only exists in a
 * secure context and the app is served over plain HTTP by default, so the
 * fallback keeps the checkout usable there - the key only has to be unique,
 * not cryptographically strong.
 */
export function newIdempotencyKey(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return `order-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
