import type { ApiFieldError, ResponseMeta, ServiceResponse } from './types';

/**
 * Builders for the response envelope.
 *
 * Pure functions with no Nest and no i18n dependency, so the envelope is
 * unit-testable without a DI container: the interceptor and the filter both
 * funnel through here and only supply the already-translated strings.
 *
 * Key insertion order is fixed at `statusCode, success, message, data`, then
 * `meta`, then `errors` — the success and error paths used to emit two
 * different orders, which made wire snapshots and eyeball diffs useless.
 */

/** Every key of the envelope, in emission order. */
export const ENVELOPE_KEYS = [
  'statusCode',
  'success',
  'message',
  'data',
  'meta',
  'errors',
] as const;

/**
 * Successful response. `meta` and `errors` are omitted when absent — never
 * written as `null` — so `Object.keys()` reflects what actually applies.
 */
export function successEnvelope<T>(
  message: string,
  data: T | null,
  meta?: ResponseMeta,
  statusCode: number = 200,
): ServiceResponse<T> {
  const response: ServiceResponse<T> = {
    statusCode,
    success: true,
    message,
    data,
  };
  if (meta !== undefined) response.meta = meta;
  return response;
}

/**
 * Failed response. `data` is always `null`: a consumer that reads
 * `response.data` on an error must never see a partial payload.
 */
export function errorEnvelope(
  statusCode: number,
  message: string,
  errors?: ApiFieldError[],
): ServiceResponse<never> {
  const response: ServiceResponse<never> = {
    statusCode,
    success: false,
    message,
    data: null,
  };
  if (errors !== undefined && errors.length > 0) response.errors = errors;
  return response;
}

/**
 * Page arithmetic in one place instead of in every controller.
 *
 * A `limit` of 0 cannot produce a page count, so it degenerates to 1 rather
 * than `Infinity` — which would otherwise reach JSON as an unserialisable value.
 */
export function paginationMeta(
  page: number,
  limit: number,
  total: number,
): {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
} {
  return {
    page,
    limit,
    total,
    totalPages: limit > 0 ? Math.ceil(total / limit) : 1,
  };
}
