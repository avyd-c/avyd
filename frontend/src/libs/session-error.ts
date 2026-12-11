/**
 * Pure classification of a failed request for session guards.
 *
 * Only a 401 ends the session — by the time a thunk sees it, the response
 * interceptor has already spent its single refresh-and-retry. A 429, 5xx or a
 * network failure is retryable and must leave the HttpOnly session alone.
 * Thunks reject with the envelope itself, so `statusCode` is read alongside
 * the axios `response.status`.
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
