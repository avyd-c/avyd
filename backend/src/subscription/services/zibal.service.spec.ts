import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ZIBAL_TEST_MERCHANT, ZibalService } from './zibal.service';

function service(env: Record<string, string | undefined>): ZibalService {
  const config = {
    get: (key: string) => env[key],
  } as unknown as ConfigService;
  return new ZibalService(config);
}

function withNodeEnv(value: string | undefined): () => void {
  const previous = process.env.NODE_ENV;
  if (value === undefined) {
    delete process.env.NODE_ENV;
  } else {
    process.env.NODE_ENV = value;
  }
  return () => {
    if (previous === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = previous;
    }
  };
}

describe('ZibalService', () => {
  describe('startPayUrl', () => {
    it('is the Zibal gateway start URL', () => {
      expect(service({}).startPayUrl).toBe('https://gateway.zibal.ir/start/');
      const real = service({ ZIBAL_MERCHANT_ID: 'merchant-real' });
      expect(real.startPayUrl).toBe('https://gateway.zibal.ir/start/');
    });
  });

  describe('merchantId', () => {
    it('falls back to the official test merchant when the env is absent', () => {
      expect(ZIBAL_TEST_MERCHANT).toBe('zibal');
      expect(service({}).merchantId).toBe('zibal');
      expect(service({}).isTestMerchant).toBe(true);
    });

    it('falls back to the test merchant when the env is empty or blank', () => {
      expect(service({ ZIBAL_MERCHANT_ID: '' }).merchantId).toBe('zibal');
      expect(service({ ZIBAL_MERCHANT_ID: '   ' }).merchantId).toBe('zibal');
      expect(service({ ZIBAL_MERCHANT_ID: '   ' }).isTestMerchant).toBe(true);
    });

    it('uses the configured merchant id, trimmed, when one is set', () => {
      const svc = service({ ZIBAL_MERCHANT_ID: '  merchant-real  ' });

      expect(svc.merchantId).toBe('merchant-real');
      expect(svc.isTestMerchant).toBe(false);
    });
  });

  describe('startup in production', () => {
    it('logs an error when production runs the test merchant', () => {
      const restoreEnv = withNodeEnv('production');
      const error = jest
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => undefined);
      try {
        service({});

        expect(error).toHaveBeenCalledWith(
          expect.stringContaining('test merchant'),
        );
      } finally {
        error.mockRestore();
        restoreEnv();
      }
    });

    it('stays silent when production uses a real merchant', () => {
      const restoreEnv = withNodeEnv('production');
      const error = jest
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => undefined);
      try {
        service({ ZIBAL_MERCHANT_ID: 'merchant-real' });

        expect(error).not.toHaveBeenCalled();
      } finally {
        error.mockRestore();
        restoreEnv();
      }
    });

    it('stays silent outside production with the test merchant', () => {
      const restoreEnv = withNodeEnv('development');
      const error = jest
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => undefined);
      try {
        service({});

        expect(error).not.toHaveBeenCalled();
      } finally {
        error.mockRestore();
        restoreEnv();
      }
    });
  });

  describe('gateway calls', () => {
    // Every mock a test installs, so `afterEach` can undo them even when an
    // assertion throws mid-test.
    let restore: () => void = () => undefined;

    afterEach(() => restore());

    function stubFetch(
      response: { ok: boolean; body: unknown } | Error | DOMException,
    ) {
      const fetchMock = jest.fn();
      // A DOMException (the abort/timeout shape fetch rejects with) is not an
      // `instanceof Error` in Node, so it must be named explicitly or it is
      // mistaken for a resolved response.
      if (response instanceof Error || response instanceof DOMException) {
        fetchMock.mockRejectedValue(response);
      } else {
        fetchMock.mockResolvedValue({
          ok: response.ok,
          json: () => Promise.resolve(response.body),
        });
      }
      const previousFetch = globalThis.fetch;
      globalThis.fetch = fetchMock as unknown as typeof fetch;
      // A real signal, so the call always gets one, and no timer is armed for
      // a gateway that never answers.
      const timeout = jest
        .spyOn(AbortSignal, 'timeout')
        .mockReturnValue(new AbortController().signal);
      restore = () => {
        globalThis.fetch = previousFetch;
        timeout.mockRestore();
      };
      return { fetchMock, timeout };
    }

    function sentBody(fetchMock: {
      mock: { calls: unknown[][] };
    }): Record<string, unknown> {
      const init = fetchMock.mock.calls[0][1] as { body: string };
      return JSON.parse(init.body) as Record<string, unknown>;
    }

    it('requests a payment in Rials and returns the trackId as a string', async () => {
      const { fetchMock, timeout } = stubFetch({
        ok: true,
        body: { trackId: 15966442233311, result: 100, message: 'success' },
      });

      const result = await service({}).requestPayment({
        amount: 626940,
        callbackUrl: 'http://localhost:3000/subscription/callback',
        description: 'avyd subscription pro 1m',
      });

      expect(result).toEqual({ trackId: '15966442233311' });
      expect(fetchMock).toHaveBeenCalledWith(
        'https://gateway.zibal.ir/v1/request',
        expect.objectContaining({
          method: 'POST',
          signal: expect.any(AbortSignal) as unknown as AbortSignal,
        }),
      );
      // Toman in, Rials to the gateway (x10); no orderId when not given.
      expect(sentBody(fetchMock)).toEqual({
        merchant: 'zibal',
        amount: 6269400,
        callbackUrl: 'http://localhost:3000/subscription/callback',
        description: 'avyd subscription pro 1m',
      });
      expect(timeout).toHaveBeenCalledWith(10_000);
    });

    it('sends the orderId only when one is given', async () => {
      const { fetchMock } = stubFetch({
        ok: true,
        body: { trackId: '222222', result: 100, message: 'success' },
      });

      await service({ ZIBAL_MERCHANT_ID: 'merchant-real' }).requestPayment({
        amount: 100000,
        callbackUrl: 'https://example.com/order/payment/callback',
        description: 'avyd order A-1001',
        orderId: '111111',
      });

      expect(sentBody(fetchMock)).toMatchObject({
        merchant: 'merchant-real',
        amount: 1000000,
        orderId: '111111',
      });
    });

    it('throws when the gateway refuses the request (result !== 100)', async () => {
      stubFetch({
        ok: true,
        body: { result: 102, message: 'merchant is invalid' },
      });

      await expect(
        service({}).requestPayment({
          amount: 1000,
          callbackUrl: 'https://example.com/callback',
          description: 'avyd subscription pro 1m',
        }),
      ).rejects.toThrow('zibal_request_failed:102');
    });

    it('throws when a successful answer carries no trackId', async () => {
      stubFetch({
        ok: true,
        body: { trackId: null, result: 100, message: 'success' },
      });

      await expect(
        service({}).requestPayment({
          amount: 1000,
          callbackUrl: 'https://example.com/callback',
          description: 'avyd subscription pro 1m',
        }),
      ).rejects.toThrow('zibal_request_failed:100');
    });

    it('throws a plain http error when the gateway answers non-2xx', async () => {
      stubFetch({ ok: false, body: {} });

      await expect(
        service({}).requestPayment({
          amount: 1000,
          callbackUrl: 'https://example.com/callback',
          description: 'avyd subscription pro 1m',
        }),
      ).rejects.toThrow('zibal_http_error');
    });

    it('verifies by numeric trackId and maps result/refNumber/amount', async () => {
      const { fetchMock, timeout } = stubFetch({
        ok: true,
        body: {
          trackId: 15966442233311,
          result: 100,
          message: 'success',
          refNumber: 'REF-1',
          cardNumber: '6037991122334455',
          amount: 11970000,
        },
      });

      const result = await service({}).verifyPayment({
        trackId: '15966442233311',
      });

      expect(result).toEqual({
        code: 100,
        refId: 'REF-1',
        cardNumber: '6037991122334455',
        amount: 11970000,
      });
      expect(fetchMock).toHaveBeenCalledWith(
        'https://gateway.zibal.ir/v1/verify',
        expect.objectContaining({
          method: 'POST',
          signal: expect.any(AbortSignal) as unknown as AbortSignal,
        }),
      );
      expect(sentBody(fetchMock)).toEqual({
        merchant: 'zibal',
        trackId: 15966442233311,
      });
      expect(timeout).toHaveBeenCalledWith(10_000);
    });

    it('maps a bare verify answer to code 0 and an empty refId', async () => {
      stubFetch({ ok: true, body: {} });

      const result = await service({}).verifyPayment({ trackId: '222222' });

      expect(result.code).toBe(0);
      expect(result.refId).toBe('');
    });

    it('throws a plain http error when verify answers non-2xx', async () => {
      stubFetch({ ok: false, body: {} });

      await expect(
        service({}).verifyPayment({ trackId: '222222' }),
      ).rejects.toThrow('zibal_http_error');
    });

    it('a payment timeout rejects like a network failure', async () => {
      const timedOut = new DOMException(
        'The operation was aborted due to timeout',
        'TimeoutError',
      );
      const { fetchMock, timeout } = stubFetch(timedOut);

      // The same shape as any fetch rejection: the service does not wrap it,
      // so the caller's existing catch maps it to the gateway-failure key.
      await expect(
        service({}).requestPayment({
          amount: 1000,
          callbackUrl: 'https://example.com/callback',
          description: 'avyd subscription pro 1m',
        }),
      ).rejects.toBe(timedOut);
      await expect(
        service({}).verifyPayment({ trackId: '222222' }),
      ).rejects.toBe(timedOut);

      expect(timeout).toHaveBeenCalledWith(10_000);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  });
});
