/**
 * Freshness decision for the unread-messages count (issue #378).
 *
 * `GET /messages/?isRead=false&page=1&limit=1` used to fire two to three times
 * per dashboard navigation: the desktop header, the mobile tab bar (both stay
 * mounted, CSS-hidden on the other breakpoint) and the «بیشتر» page each
 * dispatched it on mount. The thunk now asks this helper before it runs, so a
 * burst of mount points collapses into one request and the badge is refreshed
 * at most once per TTL window.
 *
 * PURE BY DESIGN: `now` and `ttlMs` are parameters (not `Date.now()` and the
 * constant inline) so the spec pins the boundary without a DOM or fake timers.
 */

/** How long one answer is reused before an ambient call site may refetch. */
export const UNREAD_COUNT_TTL_MS = 30_000;

/** What the messaging slice knows about the last unread-count request. */
export interface UnreadCountRequest {
  /** When the count last came back; `null` before the first answer. */
  fetchedAt: number | null;
  /** One `getUnreadCount` request is already in flight. */
  pending: boolean;
  /**
   * A caller that must not be throttled (the messages page, right after a
   * read/delete). It still never starts a second concurrent request.
   */
  force?: boolean;
}

/**
 * Should a caller dispatch `getUnreadCount()` now?
 *
 * - never while one is in flight: the mount points fire in the same commit,
 *   so the first dispatch wins and the rest are no-ops;
 * - always for a forced refresh (unless the in-flight rule above applies);
 * - always before the first answer;
 * - again once the stored answer is at least `ttlMs` old;
 * - and on a clock that jumped backwards, so a future timestamp cannot pin the
 *   badge forever.
 */
export function shouldFetchUnread(
  request: UnreadCountRequest,
  now: number = Date.now(),
  ttlMs: number = UNREAD_COUNT_TTL_MS
): boolean {
  if (request.pending) return false;
  if (request.force) return true;
  if (request.fetchedAt === null) return true;
  const age = now - request.fetchedAt;
  if (age < 0) return true;
  return age >= ttlMs;
}
