import { randomUUID } from 'node:crypto';

/** The correlation header callers may send; anything else is ignored. */
export const REQUEST_ID_HEADER = 'x-request-id';

/**
 * Printable token characters only, and a bounded length.
 *
 * The value is echoed into every log line and stored as
 * `AuditLog.requestId`, so a newline or a megabyte-long header would be log
 * injection / log flooding rather than correlation. A value that does not
 * match is replaced wholesale by a server-generated UUID instead of being
 * sanitised in place.
 */
const SANE_REQUEST_ID = /^[A-Za-z0-9._:-]{1,128}$/;

/**
 * Resolve the request id for one request: the caller's `x-request-id` when it
 * is sane, a fresh UUID otherwise. Duplicate headers arrive as an array; only
 * the first entry is considered.
 */
export function resolveRequestId(
  header: string | string[] | undefined,
): string {
  const candidate = (Array.isArray(header) ? header[0] : header)?.trim();
  if (candidate !== undefined && SANE_REQUEST_ID.test(candidate)) {
    return candidate;
  }
  return randomUUID();
}
