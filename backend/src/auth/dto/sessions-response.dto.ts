/**
 * Response shapes for the session store: `GET /auth/sessions` and
 * `POST /auth/logout-all`.
 *
 * These are RESPONSES, not request bodies. Nothing here passes through the
 * global `ValidationPipe` (`whitelist + forbidNonWhitelisted + transform`), so
 * deliberately there are no class-validator decorators — and they must never be
 * used as a `@Body()` type, where an undeclared field would be a 400.
 *
 * They are exported from this file only, not from the `dto/index.ts` barrel,
 * which stays a barrel for validated request DTOs.
 */

/** One live session of the calling user, as listed by `GET /auth/sessions`. */
export interface SessionView {
  /** Session record id. Opaque to the client: it is neither a token nor a user id. */
  id: string;

  /** ISO-8601 instant the session was created (i.e. the login that opened it). */
  createdAt: string;

  /**
   * ISO-8601 instant of the session's last use.
   *
   * Never null: a session that has not been used yet reports `createdAt`, so
   * the field is always a parsable date string and clients need no null branch.
   *
   * In this slice it always equals `createdAt` — nothing refreshes it yet. The
   * field exists so clients can render it without a special case once refresh
   * rotation (issue #95) starts tracking real reuse.
   */
  lastUsedAt: string;
}

/** `data` of the `POST /auth/logout-all` response. */
export interface LogoutAllResult {
  /**
   * How many live sessions were revoked, the caller's own session included.
   *
   * `0` is a success, not an error: the route is idempotent, so signing out
   * twice must not fail.
   */
  revokedCount: number;
}
