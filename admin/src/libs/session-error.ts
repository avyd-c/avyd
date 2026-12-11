/**
 * Pure classification of a failed request for the admin session guard.
 *
 * Mirrors `frontend/src/libs/session-error.ts`: only a 401 ends the session —
 * by the time a store sees it, the response interceptor has already spent its
 * single refresh-and-retry. 429/5xx/network failures stay retryable.
 * Envelope payloads (with `statusCode`) are accepted alongside axios errors.
 */
export function isSessionDeadError(error: unknown): boolean {
  if (error === null || typeof error !== "object") return false;
  const err = error as {
    response?: { status?: unknown };
    statusCode?: unknown;
  };
  const responseStatus = err.response?.status;
  const status =
    typeof responseStatus === "number" ? responseStatus : err.statusCode;
  return status === 401;
}
