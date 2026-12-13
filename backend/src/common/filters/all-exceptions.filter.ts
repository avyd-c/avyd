import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Inject,
} from '@nestjs/common';
import { FastifyReply, FastifyRequest } from 'fastify';
import { I18nService } from 'nestjs-i18n';
import type { ServiceResponse } from '../response/types';
import type { PlanKey } from 'src/subscription/dto/plan-response';
import { AppValidationException } from '../response/app-validation.exception';
import { PlanLimitExceededException } from 'src/subscription/exceptions/plan-limit-exceeded.exception';
import { isForeignKeyViolation } from '../prisma/prisma-errors';
import { ThrottlerException } from '@nestjs/throttler';
import { ERROR_TRACKER, ErrorTracker } from '../observability/error-tracker';

/**
 * The catch-all filter. It receives every thrown value, including the
 * `AppValidationException` the new pipe throws, and produces the same envelope
 * as the interceptor: `{ statusCode, success, message, data: null, errors? }`.
 *
 * Branch order matters — more specific first:
 * 1. `AppValidationException` — 400 with per-field `errors[]`
 * 2. `PlanLimitExceededException` — 403 with the upgrade target `requiredPlan`
 * 3. `ThrottlerException` — 429 with a translated message
 * 4. `HttpException` with a string response — try i18n translation (legacy throws)
 * 5. `HttpException` with an object response — read `message`, join if array
 * 6. Everything else — 500 with the generic failure key
 *
 * Every 5xx is also handed to the `ErrorTracker` adapter, which owns the one
 * structured error log line (correlation id, method, path, status, duration).
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  constructor(
    private readonly i18n: I18nService,
    @Inject(ERROR_TRACKER) private readonly errorTracker: ErrorTracker,
  ) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<FastifyReply>();
    const request = ctx.getRequest<FastifyRequest>();

    // `@fastify/multipart` rejects oversized parts with a raw driver error
    // (`code: FST_REQ_FILE_TOO_LARGE`, statusCode 413) that never passes
    // through the interceptor mapping (e.g. limit hit on a non-file field
    // scan). Without this branch it falls through to the generic 500 key.
    if (
      typeof exception === 'object' &&
      exception !== null &&
      (exception as { code?: unknown }).code === 'FST_REQ_FILE_TOO_LARGE'
    ) {
      const body: ServiceResponse<never> = {
        statusCode: HttpStatus.PAYLOAD_TOO_LARGE,
        success: false,
        message: this.i18n.t('upload.too_large'),
        data: null,
      };
      response.status(HttpStatus.PAYLOAD_TOO_LARGE).send(body);
      return;
    }

    if (exception instanceof AppValidationException) {
      const body: ServiceResponse<never> = {
        statusCode: HttpStatus.BAD_REQUEST,
        success: false,
        message: this.i18n.t(exception.messageKey),
        data: null,
        errors: exception.fieldErrors,
      };
      response.status(HttpStatus.BAD_REQUEST).send(body);
      return;
    }

    if (exception instanceof PlanLimitExceededException) {
      const body: ServiceResponse<never> & { requiredPlan: PlanKey | null } = {
        statusCode: HttpStatus.FORBIDDEN,
        success: false,
        message: this.i18n.t('subscription.plan_limit_exceeded'),
        data: null,
        requiredPlan: exception.requiredPlan,
      };
      response.status(HttpStatus.FORBIDDEN).send(body);
      return;
    }

    if (exception instanceof ThrottlerException) {
      const body: ServiceResponse<never> = {
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        success: false,
        message: this.i18n.t('common.too_many_requests'),
        data: null,
      };
      response.status(HttpStatus.TOO_MANY_REQUESTS).send(body);
      return;
    }

    if (isForeignKeyViolation(exception)) {
      const body: ServiceResponse<never> = {
        statusCode: HttpStatus.BAD_REQUEST,
        success: false,
        message: this.i18n.t('common.invalid_reference'),
        data: null,
      };
      response.status(HttpStatus.BAD_REQUEST).send(body);
      return;
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const res = exception.getResponse();
      this.track(exception, request, response, status);

      // Legacy throw: `throw new NotFoundException(i18n.t('menu.menu_not_found'))`.
      // If we translate the string again, `I18nService` returns it verbatim
      // (missing key returns the key itself), so the wire is unchanged.
      if (typeof res === 'string') {
        const body: ServiceResponse<never> = {
          statusCode: status,
          success: false,
          message: this.i18n.t(res),
          data: null,
        };
        response.status(status).send(body);
        return;
      }

      // Legacy throw: `throw new BadRequestException({ message: 'key' })` or
      // `{ message: ['a', 'b'] }` from `ValidationPipe` (old pipe).
      if (typeof res === 'object' && res !== null && 'message' in res) {
        const msg = (res as { message: string | string[] }).message;
        const message = Array.isArray(msg) ? msg.join(', ') : msg;
        const body: ServiceResponse<never> = {
          statusCode: status,
          success: false,
          message: this.i18n.t(message),
          data: null,
        };
        response.status(status).send(body);
        return;
      }

      // Any other HttpException — fall back to its own message.
      const body: ServiceResponse<never> = {
        statusCode: status,
        success: false,
        message: this.i18n.t(exception.message),
        data: null,
      };
      response.status(status).send(body);
      return;
    }

    // Non-HTTP error (programming bug, DB driver exception, etc.).
    this.track(exception, request, response, HttpStatus.INTERNAL_SERVER_ERROR);

    const body: ServiceResponse<never> = {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      success: false,
      message: this.i18n.t('common.operation_unsuccessful'),
      data: null,
    };
    response.status(HttpStatus.INTERNAL_SERVER_ERROR).send(body);
  }

  /**
   * Hand one 5xx to the tracker adapter. 4xx are normal client outcomes and
   * are already visible in the request log, so they are not tracked.
   *
   * The query string is dropped before it reaches the tracker: track/cancel
   * tokens and phone numbers live there. `reply.elapsedTime` is Fastify's own
   * request timer, so the duration matches the request log line.
   */
  private track(
    exception: unknown,
    request: FastifyRequest | undefined,
    reply: FastifyReply,
    status: number,
  ): void {
    if (status < 500) return;
    this.errorTracker.capture(exception, {
      requestId: request?.id,
      method: request?.method,
      path: (request?.url ?? '/').split('?')[0],
      status,
      durationMs: Math.round(reply.elapsedTime ?? 0),
    });
  }
}
