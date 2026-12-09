import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { I18nService } from 'nestjs-i18n';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import {
  DataResult,
  isResult,
  MessageResult,
  PaginatedResult,
} from '../response/result';
import { paginationMeta, successEnvelope } from '../response/envelope';
import type {
  ApiFieldError,
  I18nArgs,
  ResponseMeta,
  ServiceResponse,
} from '../response/types';

/** The legacy hand-built envelope, narrowed to what the contract keeps. */
interface LegacyEnvelope {
  message?: unknown;
  data?: unknown;
  errors?: ApiFieldError[];
  meta?: ResponseMeta;
}

/** The legacy `{ data, message }` pair several controllers still return. */
interface LegacyPair {
  data: unknown;
  message: string;
}

/**
 * The single place a handler's return value becomes the response envelope.
 *
 * Five accepted inputs, in a fixed precedence:
 *
 * 1. a `Result` — the new path, mapped by kind
 * 2. a `string` — the message, already rendered by the caller
 * 3. `{ success, statusCode, ... }` — a legacy hand-built envelope, normalised
 * 4. `{ data, message }` — the legacy partial pair
 * 5. anything else — the payload, carrying the global success message
 *
 * Cases 2–4 exist only so the 58 existing routes behave identically while the
 * modules migrate; new controllers return a `Result` or bare data. Detection is
 * by `instanceof` for 1 and by narrow shape tests for 3–4 — never the old
 * `'success' in response && 'statusCode' in response` sniff, nor
 * `response.data ?? response`, which unwrapped a null `data` into the wrapper
 * and turned a `undefined` return into a `TypeError` and a 500.
 */
@Injectable()
export class ResponseInterceptor<T = unknown>
  implements NestInterceptor<T, ServiceResponse<T>>
{
  constructor(private readonly i18n: I18nService) {}

  intercept(
    context: ExecutionContext,
    next: CallHandler<T>,
  ): Observable<ServiceResponse<T>> {
    const statusCode = this.resolveStatusCode(context);
    return next
      .handle()
      .pipe(
        map(
          (response: unknown): ServiceResponse<T> =>
            this.mapResponse(response, statusCode),
        ),
      );
  }

  private resolveStatusCode(context: ExecutionContext): number {
    const handler =
      typeof context.getHandler === 'function'
        ? (context.getHandler() as unknown)
        : undefined;
    const httpCode: unknown =
      handler !== undefined
        ? (Reflect.getMetadata('__httpCode__', handler as object) as unknown)
        : undefined;
    if (typeof httpCode === 'number') return httpCode;
    const rawRequest: unknown =
      typeof context.switchToHttp === 'function'
        ? context.switchToHttp().getRequest?.()
        : undefined;
    const request =
      typeof rawRequest === 'object' && rawRequest !== null
        ? (rawRequest as { method?: unknown })
        : undefined;
    const method =
      typeof request?.method === 'string'
        ? request.method.toUpperCase()
        : undefined;
    return method === 'POST' ? 201 : 200;
  }

  private mapResponse(
    response: unknown,
    statusCode: number = 200,
  ): ServiceResponse<T> {
    if (isResult(response)) return this.fromResult(response, statusCode);

    if (typeof response === 'string') {
      return this.build(statusCode, response, null);
    }

    if (isLegacyEnvelope(response)) {
      // Normalise rather than pass through: a hand-built body may be missing
      // `data` (both `password.service` returns) and emits its keys in a
      // different order from the success path.
      return this.build(
        statusCode,
        typeof response.message === 'string'
          ? response.message
          : this.defaultMessage(),
        response.data ?? null,
        response.meta,
        response.errors,
      );
    }

    if (isLegacyPair(response)) {
      return this.build(statusCode, response.message, response.data);
    }

    return this.build(statusCode, this.defaultMessage(), response ?? null);
  }

  private fromResult(
    result: unknown,
    statusCode: number = 200,
  ): ServiceResponse<T> {
    if (result instanceof PaginatedResult) {
      return this.build(
        statusCode,
        this.defaultMessage(),
        result.items,
        paginationMeta(result.page, result.limit, result.total),
      );
    }

    if (result instanceof MessageResult) {
      return this.build(
        statusCode,
        this.renderKey(result.messageKey, result.args),
        result.data,
      );
    }

    if (result instanceof DataResult) {
      return this.build(statusCode, this.defaultMessage(), result.data);
    }

    // Unreachable while `isResult` covers the three classes.
    return this.build(statusCode, this.defaultMessage(), null);
  }

  private build(
    statusCode: number,
    message: string,
    data: unknown,
    meta?: ResponseMeta,
    errors?: ApiFieldError[],
  ): ServiceResponse<T> {
    const response = successEnvelope(
      message,
      data ?? null,
      meta,
      statusCode,
    ) as ServiceResponse<T>;
    if (errors !== undefined && errors.length > 0) response.errors = errors;
    return response;
  }

  private defaultMessage(): string {
    return this.i18n.t('common.operation_successful');
  }

  /** The domain layer supplies keys; this is where they become a sentence. */
  private renderKey(messageKey: string, args?: I18nArgs): string {
    return args
      ? this.i18n.t(messageKey, args as Record<string, unknown>)
      : this.i18n.t(messageKey);
  }
}

function isLegacyEnvelope(response: unknown): response is LegacyEnvelope {
  return (
    typeof response === 'object' &&
    response !== null &&
    'success' in response &&
    'statusCode' in response
  );
}

function isLegacyPair(response: unknown): response is LegacyPair {
  if (typeof response !== 'object' || response === null) return false;
  if (!('data' in response) || !('message' in response)) return false;
  return typeof (response as { message: unknown }).message === 'string';
}
