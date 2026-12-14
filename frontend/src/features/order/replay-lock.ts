import type { QueueStorage } from "./offline-queue";

/**
 * Cross-tab lease for the offline replay (#291, slice C of #212).
 *
 * Two tabs of the dashboard share one `localStorage` queue: without a lock a
 * reconnect would make both flush it and send every order twice. The server's
 * idempotency key makes the duplicate harmless, but "harmless" is not the
 * same as "once" - each tab would also spend rate limit and flip the shared
 * per-entry state against the other.
 *
 * The lease is a timestamped owner record, not a mutex: `localStorage` has no
 * compare-and-swap, so two tabs that read "free" in the same millisecond can
 * both write. The window is a few instructions wide, the lease has to expire
 * before a stale tab can be stolen from, and a write is always read back - the
 * loser of a race notices. Everything is storage-injected and pure, so
 * `replay-lock.spec.ts` pins the rules without a DOM.
 */

/** Namespaced key; never part of the order queue itself. */
export const ORDER_REPLAY_LOCK_KEY = "avyd:order-replay-lock";

/**
 * How long one lease lasts. Long enough for a slow order (the axios client
 * retries a 401 once), short enough that a crashed tab stops blocking the next
 * one within half a minute. The holder renews it before every send.
 */
export const REPLAY_LOCK_TTL_MS = 30_000;

export interface ReplayLock {
  /** Unique id of the tab that holds the lease. */
  owner: string;
  /** Epoch ms after which the lease may be taken over. */
  expiresAt: number;
}

/**
 * The real storage, or `null` on the server / when the browser blocks it.
 * Same guard as the queue: even reading `window.localStorage` can throw.
 */
function lockStorage(storage?: QueueStorage): QueueStorage | null {
  if (storage) return storage;
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function safeGet(store: QueueStorage): string | null {
  try {
    return store.getItem(ORDER_REPLAY_LOCK_KEY);
  } catch {
    return null;
  }
}

/**
 * Parse a stored lease. A malformed, half-written or unknown-shaped payload
 * reads as `null` (no lock): a broken record must never block the queue
 * forever.
 */
export function parseReplayLock(raw: string | null): ReplayLock | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return null;
    const { owner, expiresAt } = parsed as {
      owner?: unknown;
      expiresAt?: unknown;
    };
    if (typeof owner !== "string" || !owner.trim()) return null;
    if (typeof expiresAt !== "number" || !Number.isFinite(expiresAt)) {
      return null;
    }
    return { owner, expiresAt };
  } catch {
    return null;
  }
}

/** Is this lease still in force at `now`? */
export function replayLockActive(
  lock: ReplayLock | null,
  now: number = Date.now()
): lock is ReplayLock {
  return !!lock && lock.expiresAt > now;
}

/** Does another live tab hold the lease? An expired lease never counts. */
export function replayLockHeldByOther(
  lock: ReplayLock | null,
  owner: string,
  now: number = Date.now()
): boolean {
  return replayLockActive(lock, now) && lock.owner !== owner;
}

/**
 * Take or renew the lease for `owner`. `false` means another tab is flushing
 * (or storage is unavailable), and this tab must not send anything.
 *
 * No compare-and-swap exists, so the claim is written and read back: if two
 * tabs raced, only one sees its own owner afterwards.
 */
export function acquireReplayLock(
  storage: QueueStorage | undefined,
  owner: string,
  now: number = Date.now(),
  ttlMs: number = REPLAY_LOCK_TTL_MS
): boolean {
  const store = lockStorage(storage);
  if (!store || !owner.trim()) return false;

  const current = parseReplayLock(safeGet(store));
  if (replayLockHeldByOther(current, owner, now)) return false;

  const ttl =
    Number.isFinite(ttlMs) && ttlMs > 0 ? ttlMs : REPLAY_LOCK_TTL_MS;
  try {
    store.setItem(
      ORDER_REPLAY_LOCK_KEY,
      JSON.stringify({ owner, expiresAt: now + ttl } satisfies ReplayLock)
    );
  } catch {
    return false;
  }
  return parseReplayLock(safeGet(store))?.owner === owner;
}

/**
 * Drop the lease if `owner` still holds it. A tab that lost the lease (its
 * lease expired and another tab took over) must not delete the new holder's
 * record, so the owner is checked first.
 */
export function releaseReplayLock(
  storage: QueueStorage | undefined,
  owner: string
): boolean {
  const store = lockStorage(storage);
  if (!store) return false;
  if (parseReplayLock(safeGet(store))?.owner !== owner) return false;
  try {
    store.removeItem(ORDER_REPLAY_LOCK_KEY);
    return true;
  } catch {
    return false;
  }
}
