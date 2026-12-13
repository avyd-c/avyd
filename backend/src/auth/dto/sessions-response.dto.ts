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
  /**
   * Session record id. Opaque to the client: it is neither a token nor a user
   * id. It is the `:id` of `DELETE /auth/sessions/:id`.
   */
  id: string;

  /**
   * Stable device identity. Never null: a session opened without a
   * client-supplied device id (or created before device ids existed) reports
   * its own session id as the device id (an "implicit device").
   */
  deviceId: string;

  /**
   * Client-supplied label for the device, or null when the client sent none.
   * Free-form text; clients must render it as data, never as markup.
   */
  deviceName: string | null;

  /**
   * `User-Agent` header captured at login, or null when it was absent.
   * Preserved across refresh rotations; never updated by listing.
   */
  userAgent: string | null;

  /** ISO-8601 instant the session was created (i.e. the login that opened it). */
  createdAt: string;

  /**
   * ISO-8601 instant of the session's last use (login or refresh rotation).
   *
   * Never null: a session that has not been used yet reports `createdAt`, so
   * the field is always a parsable date string and clients need no null branch.
   *
   * Renamed from `lastUsedAt` in the device-session contract; no client
   * consumed the old name.
   */
  lastSeenAt: string;

  /**
   * True for the session the request itself is using (the access token's
   * `sid` claim), false for every other row. An access token minted before
   * the `sid` claim existed yields false for every row until the next refresh.
   */
  current: boolean;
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
