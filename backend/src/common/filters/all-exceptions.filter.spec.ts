import {
  BadRequestException,
  HttpException,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import { AllExceptionsFilter } from './all-exceptions.filter';
import { AppValidationException } from '../response/app-validation.exception';
import { PlanLimitExceededException } from 'src/subscription/exceptions/plan-limit-exceeded.exception';
import type { ServiceResponse } from '../response/types';

function setup() {
  // Identity translation: assertions stay on keys, never on sentences.
  const i18n = { t: jest.fn((key: string) => key) };
  const errorTracker = { capture: jest.fn() };
  const filter = new AllExceptionsFilter(i18n as never, errorTracker as never);
  const sent: { status?: number; body?: ServiceResponse }[] = [];
  const host = {
    switchToHttp: () => ({
      getRequest: () => ({
        method: 'GET',
        url: '/orders?phone=09121234567&token=secret',
        id: 'req-1',
      }),
      getResponse: () => ({
        elapsedTime: 12,
        status: jest.fn((code: number) => {
          sent.push({ status: code });
          return {
            send: jest.fn((body: ServiceResponse) => {
              sent.push({ body });
            }),
          };
        }),
      }),
    }),
  } as never;
  return { filter, host, sent, i18n, errorTracker };
}

function bodyOf(sent: { body?: ServiceResponse }[]): ServiceResponse {
  const entry = sent.find((s) => s.body !== undefined);
  if (!entry?.body) throw new Error('filter sent no body');
  return entry.body;
}

describe('AllExceptionsFilter', () => {
  it('translates a domain key on a string HttpException', () => {
    const { filter, host, sent, i18n } = setup();

    filter.catch(new NotFoundException('menu.menu_not_found'), host);

    expect(sent[0].status).toBe(404);
    expect(i18n.t).toHaveBeenCalledWith('menu.menu_not_found');
    expect(bodyOf(sent)).toMatchObject({
      statusCode: 404,
      success: false,
      message: 'menu.menu_not_found',
      data: null,
    });
  });

  it('passes an already-rendered sentence through untouched', () => {
    const { filter, host, sent } = setup();
    const sentence = 'خروج با موفقیت انجام شد';

    filter.catch(new BadRequestException(sentence), host);

    // `t()` returns a missing key verbatim, so a legacy translated throw
    // renders exactly once instead of double-translating.
    expect(bodyOf(sent).message).toBe(sentence);
  });

  it('answers a throttle rejection with the translated 429 key', () => {
    const { filter, host, sent, i18n } = setup();

    filter.catch(new ThrottlerException(), host);

    expect(sent[0].status).toBe(429);
    expect(i18n.t).toHaveBeenCalledWith('common.too_many_requests');
    expect(bodyOf(sent)).toMatchObject({
      statusCode: 429,
      success: false,
      message: 'common.too_many_requests',
      data: null,
    });
  });

  it('translates a Prisma foreign-key violation to 400', () => {
    const { filter, host, sent, i18n } = setup();
    const err = Object.assign(new Error('prisma failure'), { code: 'P2003' });

    filter.catch(err, host);

    expect(sent[0].status).toBe(400);
    expect(i18n.t).toHaveBeenCalledWith('common.invalid_reference');
    expect(bodyOf(sent)).toMatchObject({
      statusCode: 400,
      success: false,
      message: 'common.invalid_reference',
      data: null,
    });
  });

  it('keeps per-field detail on an AppValidationException', () => {
    const { filter, host, sent } = setup();
    const errors = [
      { field: 'name', code: 'validation.isString', message: 'x' },
    ];

    filter.catch(new AppValidationException(errors), host);

    expect(sent[0].status).toBe(400);
    expect(bodyOf(sent)).toMatchObject({
      statusCode: 400,
      success: false,
      message: 'common.validation_failed',
      data: null,
      errors,
    });
  });

  it('answers a plan denial with 403 and the upgrade target', () => {
    const { filter, host, sent, i18n } = setup();

    filter.catch(new PlanLimitExceededException('pro'), host);

    expect(sent[0].status).toBe(403);
    expect(i18n.t).toHaveBeenCalledWith('subscription.plan_limit_exceeded');
    expect(bodyOf(sent)).toMatchObject({
      statusCode: 403,
      success: false,
      message: 'subscription.plan_limit_exceeded',
      data: null,
      requiredPlan: 'pro',
    });
  });

  it('sends requiredPlan null when no higher plan exists', () => {
    const { filter, host, sent } = setup();

    filter.catch(new PlanLimitExceededException(null), host);

    expect(sent[0].status).toBe(403);
    const body = bodyOf(sent);
    expect(body).toMatchObject({
      statusCode: 403,
      success: false,
      data: null,
      requiredPlan: null,
    });
    // The key is always present on a plan denial, even when it is null — the
    // client branches on its presence, not on the 403 alone.
    expect('requiredPlan' in body).toBe(true);
  });

  it('omits requiredPlan on every other error', () => {
    const { filter, host, sent } = setup();

    filter.catch(new NotFoundException('menu.menu_not_found'), host);

    expect('requiredPlan' in bodyOf(sent)).toBe(false);
  });

  it('joins an array message from a legacy object response', () => {
    const { filter, host, sent } = setup();

    filter.catch(
      new HttpException({ message: ['a', 'b'], error: 'x' }, 400),
      host,
    );

    expect(bodyOf(sent).message).toBe('a, b');
  });

  it('answers a programming bug with the generic 500 key', () => {
    const { filter, host, sent, i18n } = setup();

    filter.catch(new TypeError('cannot read property'), host);

    expect(sent[0].status).toBe(500);
    expect(i18n.t).toHaveBeenCalledWith('common.operation_unsuccessful');
    expect(bodyOf(sent).data).toBeNull();
  });

  it('never calls send twice for one exception', () => {
    const { filter, host, sent } = setup();

    filter.catch(new NotFoundException('user.user_not_found'), host);

    expect(sent.filter((s) => s.body !== undefined)).toHaveLength(1);
  });

  it('answers a multipart limit rejection with 413', () => {
    // `@fastify/multipart` rejects oversized parts with a raw driver error
    // (`code: FST_REQ_FILE_TOO_LARGE`), never an HttpException. Without this
    // branch it falls through to the generic 500 key.
    const { filter, host, sent, i18n } = setup();
    const fastifyError = Object.assign(new Error('request file too large'), {
      code: 'FST_REQ_FILE_TOO_LARGE',
      statusCode: 413,
    });

    filter.catch(fastifyError, host);

    expect(sent[0].status).toBe(413);
    expect(i18n.t).toHaveBeenCalledWith('upload.too_large');
    expect(bodyOf(sent)).toMatchObject({
      statusCode: 413,
      success: false,
      message: 'upload.too_large',
      data: null,
    });
  });

  it('reports a non-HTTP exception with the request id', () => {
    const { filter, host, errorTracker } = setup();
    const exception = new TypeError('cannot read property');

    filter.catch(exception, host);

    expect(errorTracker.capture).toHaveBeenCalledTimes(1);
    expect(errorTracker.capture).toHaveBeenCalledWith(exception, {
      requestId: 'req-1',
      method: 'GET',
      path: '/orders',
      status: 500,
      durationMs: 12,
    });
  });

  it('reports a 5xx HttpException through the tracker too', () => {
    const { filter, host, errorTracker } = setup();

    filter.catch(
      new ServiceUnavailableException('common.operation_unsuccessful'),
      host,
    );

    expect(errorTracker.capture).toHaveBeenCalledTimes(1);
    const call = errorTracker.capture.mock.calls[0] as [unknown, object];
    expect(call[1]).toMatchObject({
      requestId: 'req-1',
      status: 503,
    });
  });

  it('keeps the 500 envelope without leaking detail', () => {
    const { filter, host, sent } = setup();

    filter.catch(new TypeError('cannot read property'), host);

    expect(sent[0].status).toBe(500);
    const body = bodyOf(sent);
    expect(body).toMatchObject({
      statusCode: 500,
      success: false,
      message: 'common.operation_unsuccessful',
      data: null,
    });
    expect(JSON.stringify(body)).not.toContain('cannot read property');
  });

  it.each([
    ['401', () => new UnauthorizedException('auth.unauthorized')],
    ['404', () => new NotFoundException('menu.menu_not_found')],
    ['429', () => new ThrottlerException()],
  ])('does not report a normal %s to the tracker', (_label, make) => {
    const { filter, host, errorTracker } = setup();

    filter.catch(make(), host);

    expect(errorTracker.capture).not.toHaveBeenCalled();
  });

  it('never passes the query string with its phone number or token', () => {
    const { filter, host, errorTracker } = setup();

    filter.catch(new TypeError('cannot read property'), host);

    const text = JSON.stringify(errorTracker.capture.mock.calls);
    expect(text).not.toContain('09121234567');
    expect(text).not.toContain('secret');
  });
});
