/**
 * Wire-level types shared by the response layer.
 *
 * These are the single definition of the response envelope — the old duplicate
 * in `common/types/response.interface.ts` (optional `data`) was removed once
 * nothing imported it anymore. Nothing here may import Nest or nestjs-i18n: this file is pure
 * types so it stays usable from both the server and the client contract.
 */

/** Values that `nestjs-i18n`'s string formatter can interpolate. */
export type I18nArgs = Record<string, string | number | boolean>;

/**
 * A single field-level failure, as sent on the wire for a 4xx input error.
 *
 * - `field` is a dotted path from the DTO root (`items.0.qty`) or `(body)`.
 * - `code` is the resolved i18n key, stable across languages, for client logic.
 * - `message` is the same key rendered in the request language, for display.
 */
export interface ApiFieldError {
  field: string;
  code: string;
  message: string;
}

/** Standard pagination block — `meta` on every list response. */
export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

/**
 * `PaginationMeta` plus any per-endpoint extras an aggregate route needs.
 * Today every route that carries `meta` carries exactly the pagination keys.
 */
export type ResponseMeta = PaginationMeta & Record<string, unknown>;

/**
 * The global response envelope. `data` is always present; `errors` and `meta`
 * are present only when they apply and are omitted entirely otherwise, so
 * consumers can distinguish "no errors" from "an empty errors list".
 */
export interface ServiceResponse<T = unknown> {
  statusCode: number;
  success: boolean;
  message: string;
  data: T | null;
  errors?: ApiFieldError[];
  meta?: ResponseMeta;
}
