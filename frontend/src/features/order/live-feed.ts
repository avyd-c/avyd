import type { OrderFeedItemType } from "@/store/order/orderSlice";

/**
 * The decision layer behind both order pollers — the owner board feed and the
 * public tracking page.
 *
 * Everything here is a pure function of its arguments: no `document`, no
 * timers, no store. That is deliberate, because the two rules these helpers
 * encode (when to refetch, when to slow down) are the ones a poller gets wrong
 * silently — an over-eager poll burns the rate limit and an over-eager refetch
 * blanks a row. `live-feed.spec.ts` pins them in a Node environment, the same
 * way `api-errors.spec.ts` and `editor-draft.spec.ts` do.
 */

/** Owner board: one cheap feed poll per half-minute. */
export const FEED_POLL_MS = 30_000;
/** Public tracking: one order, so it stays quicker than the board. */
export const TRACK_POLL_MS = 15_000;
/** How many changed rows a single feed poll asks for. */
export const FEED_PAGE_SIZE = 50;
/** Each consecutive failure waits one more step than the last. */
export const POLL_BACKOFF_STEP_MS = 30_000;
/** Ceiling for the stretched wait, and the wait a throttled poll jumps to. */
export const POLL_MAX_MS = 300_000;
/** How long a paused poller sleeps before looking at the clock again. */
export const POLL_RECHECK_MS = 60_000;
/** Stand-in interval for a caller that hands in a nonsensical base. */
const POLL_FALLBACK_MS = 30_000;

/** The part of a feed response these helpers read. */
export interface FeedLike {
  hasChanges?: boolean;
  hasMore?: boolean;
  serverTime?: string | null;
  nextCursorUpdatedAt?: string | null;
  nextCursorId?: string | null;
  updated?: readonly OrderFeedItemType[] | null;
}

/**
 * Does this feed response mean the board is now stale?
 *
 * `hasChanges` is the server's own answer — it already accounts for the
 * watermark, so anything else here (a client clock, a count comparison) would be
 * a second, worse idea. A missing payload counts as "no".
 */
export function shouldRefetch(feed: FeedLike | null | undefined): boolean {
  return !!feed?.hasChanges;
}

/**
 * The feed rows the board has never seen, in feed order.
 *
 * The `since` boundary is inclusive, so a row the merge already patched comes
 * back on the next poll — that is a repeat, not a new order, and it must not
 * produce a second toast. Ids are deduped on the way out for the same reason.
 */
export function freshItems<T extends { id: string }>(
  knownIds: readonly string[],
  updated: readonly T[] | null | undefined
): T[] {
  const known = new Set(knownIds);
  const seen = new Set<string>();
  const fresh: T[] = [];

  for (const item of updated ?? []) {
    const id = item?.id;
    if (!id || known.has(id) || seen.has(id)) continue;
    seen.add(id);
    fresh.push(item);
  }

  return fresh;
}

/** `freshItems` as ids — the shape a "which orders are new?" check wants. */
export function detectNewIds(
  knownIds: readonly string[],
  updated: readonly { id: string }[] | null | undefined
): string[] {
  return freshItems(knownIds, updated).map((item) => item.id);
}

/**
 * How long to wait after a failed poll.
 *
 * Additive rather than exponential: a 15–30s poller that doubles lands at
 * minutes within three failures, which is slower than the user tolerating. One
 * extra step per failure, capped at `POLL_MAX_MS`.
 */
export function backoffDelay(
  baseMs: number,
  failures: number,
  maxMs: number = POLL_MAX_MS
): number {
  const base =
    Number.isFinite(baseMs) && baseMs > 0 ? baseMs : POLL_FALLBACK_MS;
  const steps = Number.isFinite(failures) ? Math.max(0, Math.floor(failures)) : 0;
  return Math.min(base + steps * POLL_BACKOFF_STEP_MS, Math.max(base, maxMs));
}

/**
 * The walk state one feed poller keeps between ticks.
 *
 * A change set larger than `limit` is read as a *walk*: the first page is
 * bounded below by `since`, and every later page continues strictly below the
 * last served row with the cursor pair the server returned. `since` must not
 * move while the walk runs, and `walkSince` remembers the **first** page's
 * `serverTime` — the only watermark that is safe to advance to, because a later
 * page's `serverTime` is stamped later and would skip an update written while
 * the walk was in flight.
 */
export interface FeedWalk {
  /** Inclusive floor of the walk; unchanged until the walk finishes. */
  since?: string;
  /** `serverTime` of the first page; becomes `since` when the walk finishes. */
  walkSince?: string;
  /** Keyset continuation of the walk; always both or neither. */
  cursorUpdatedAt?: string;
  cursorId?: string;
}

/** The exact query the next tick sends for a walk. */
export type FeedWalkQuery = Pick<
  FeedWalk,
  "since" | "cursorUpdatedAt" | "cursorId"
>;

/** Trims a server string; blank and absent are the same thing on the wire. */
function wireText(value: string | null | undefined): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

/** Does this walk have a continuation page to ask for? */
export function walkHasCursor(walk: FeedWalk): boolean {
  return !!walk.cursorUpdatedAt && !!walk.cursorId;
}

/**
 * The query for the next tick: `since` plus the cursor pair when the walk has
 * one. Half a pair is never sent (the server rejects it with a 400), and a
 * cursor is never fabricated from a row id.
 */
export function feedWalkQuery(walk: FeedWalk): FeedWalkQuery {
  const query: FeedWalkQuery = {};
  const since = wireText(walk.since);
  if (since) query.since = since;
  if (walkHasCursor(walk)) {
    query.cursorUpdatedAt = walk.cursorUpdatedAt;
    query.cursorId = walk.cursorId;
  }
  return query;
}

/**
 * The walk state after one feed response.
 *
 * The watermark may only move when the server has actually delivered every
 * change since it, and only to the FIRST page's `serverTime`:
 *
 * - a response to a cursor-less request opens a walk and remembers its
 *   `serverTime` as `walkSince`;
 * - `hasMore` with a `nextCursor*` pair continues the walk, keeping `since`;
 * - `hasMore` without one means an old server: keep `since`, drop the cursor so
 *   no half-walk is ever sent, and let the next poll re-read page one (ids
 *   dedupe the repeats);
 * - `!hasMore` finishes the walk: `since` moves to `walkSince` and the cursor
 *   is cleared.
 *
 * A failed or empty response never moves the walk.
 */
export function advanceWalk(
  walk: FeedWalk,
  feed: FeedLike | null | undefined
): FeedWalk {
  if (!feed) return walk;

  const requestedCursor = walkHasCursor(walk);
  const serverTime = wireText(feed.serverTime);
  // Only a cursor-less request may open the walk: a later page's serverTime is
  // stamped after the walk began and is not a safe watermark.
  const walkSince = requestedCursor
    ? walk.walkSince
    : (serverTime ?? walk.walkSince);

  if (feed.hasMore) {
    const cursorUpdatedAt = wireText(feed.nextCursorUpdatedAt);
    const cursorId = wireText(feed.nextCursorId);
    if (cursorUpdatedAt && cursorId) {
      return { since: walk.since, walkSince, cursorUpdatedAt, cursorId };
    }
    // Old server: it has more rows but cannot continue them.
    return { since: walk.since };
  }

  return { since: walkSince ?? walk.since };
}

/** A hidden tab and a disconnected browser are both reasons not to ask. */
export function canPoll(visible: boolean, online: boolean): boolean {
  return visible && online;
}

/** Statuses after which an order can no longer move — the poller stops here. */
export function isTerminalStatus(status: string | null | undefined): boolean {
  return status === "completed" || status === "cancelled";
}

/**
 * HTTP status out of a rejected thunk payload.
 *
 * A thunk rejects with `error.response.data`, so the status arrives inside the
 * envelope (`{ statusCode, message }`), not as `err.response.status`.
 */
export function statusOf(err: unknown): number | undefined {
  if (typeof err !== "object" || err === null) return undefined;
  const payload = err as { statusCode?: unknown; response?: { status?: unknown } };
  if (typeof payload.statusCode === "number") return payload.statusCode;
  return typeof payload.response?.status === "number"
    ? payload.response.status
    : undefined;
}

/**
 * A throttled poll jumps straight to the ceiling instead of adding one step —
 * the server has just said the current rate is too high, and one more step of it
 * would only earn another 429.
 */
export function isThrottled(err: unknown): boolean {
  return statusOf(err) === 429;
}
