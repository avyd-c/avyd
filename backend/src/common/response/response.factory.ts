import { Injectable } from '@nestjs/common';
import type { I18nArgs } from './types';
import { DataResult, MessageResult, PaginatedResult } from './result';

/**
 * Builds the result a controller returns.
 *
 * Injectable so controllers depend on a narrow abstraction and the factory can
 * be swapped in a test — and so the interceptor stays the only class that knows
 * how a result becomes an envelope. Nothing here imports Nest's HTTP types.
 */
@Injectable()
export class ResponseFactory {
  /** Plain payload; the interceptor supplies `common.operation_successful`. */
  data<T>(data: T): DataResult<T> {
    return new DataResult(data);
  }

  /** Payload plus an i18n key the interceptor translates. */
  message<T>(data: T, messageKey: string, args?: I18nArgs): MessageResult<T> {
    return new MessageResult(data, messageKey, args);
  }

  /** Message only — the payload is null on the wire. */
  messageOnly(messageKey: string, args?: I18nArgs): MessageResult<null> {
    return new MessageResult(null, messageKey, args);
  }

  /** A list plus page arithmetic, hoisted into `meta` by the interceptor. */
  paginated<T>(
    items: T[],
    page: number,
    limit: number,
    total: number,
  ): PaginatedResult<T> {
    return new PaginatedResult(items, page, limit, total);
  }
}
