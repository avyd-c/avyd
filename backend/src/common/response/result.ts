import type { I18nArgs } from './types';

/**
 * The value a controller may return to describe its own response.
 *
 * This exists so the interceptor stops guessing. The previous implementation
 * sniffed for `'success' in response && 'statusCode' in response`, which let
 * any payload happen to match, and fell through to `response.data ?? response`
 * for everything else, which re-wrapped a payload whose `data` was null.
 *
 * Detection is by `instanceof` only — see `isResult`.
 */

/** A plain payload; the interceptor supplies the global success message. */
export class DataResult<T> {
  constructor(readonly data: T) {}
}

/** A payload plus an i18n key the interceptor translates. */
export class MessageResult<T> {
  constructor(
    readonly data: T | null,
    readonly messageKey: string,
    readonly args?: I18nArgs,
  ) {}
}

/** A list plus its page arithmetic, hoisted into `meta` by the interceptor. */
export class PaginatedResult<T> {
  readonly totalPages: number;

  constructor(
    readonly items: T[],
    readonly page: number,
    readonly limit: number,
    readonly total: number,
  ) {
    // Guard the division the same way `paginationMeta` does: a limit of 0 must
    // not put `Infinity` on the wire.
    this.totalPages = limit > 0 ? Math.ceil(total / limit) : 1;
  }
}

export type ServiceResult<T = unknown> =
  | DataResult<T>
  | MessageResult<T>
  | PaginatedResult<T>;

/**
 * The only way the response layer decides that a handler returned a result.
 *
 * `instanceof` on the three classes, never a shape test. A resource document
 * carrying a `data` field of its own therefore cannot be mistaken for an
 * envelope, which is exactly the failure the old duck-typing had.
 */
export function isResult(value: unknown): value is ServiceResult<unknown> {
  return (
    value instanceof DataResult ||
    value instanceof MessageResult ||
    value instanceof PaginatedResult
  );
}
