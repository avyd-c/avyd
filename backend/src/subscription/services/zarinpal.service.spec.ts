import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ZarinpalService } from './zarinpal.service';

function service(env: Record<string, string | undefined>): ZarinpalService {
  const config = {
    get: (key: string) => env[key],
  } as unknown as ConfigService;
  return new ZarinpalService(config);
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

describe('ZarinpalService', () => {
  describe('isSandbox', () => {
    // The getter is private; the payment URLs are the observable behaviour.
    it('uses the sandbox gateway when ZARINPAL_SANDBOX=true', () => {
      expect(service({ ZARINPAL_SANDBOX: 'true' }).startPayUrl).toBe(
        'https://sandbox.zarinpal.com/pg/StartPay/',
      );
    });

    it('uses the real gateway when ZARINPAL_SANDBOX=false', () => {
      expect(service({ ZARINPAL_SANDBOX: 'false' }).startPayUrl).toBe(
        'https://www.zarinpal.com/pg/StartPay/',
      );
    });

    it('defaults to sandbox when ZARINPAL_SANDBOX is absent', () => {
      expect(service({}).startPayUrl).toBe(
        'https://sandbox.zarinpal.com/pg/StartPay/',
      );
    });

    it('defaults to sandbox when ZARINPAL_SANDBOX is empty', () => {
      expect(service({ ZARINPAL_SANDBOX: '' }).startPayUrl).toBe(
        'https://sandbox.zarinpal.com/pg/StartPay/',
      );
    });
  });

  describe('startup in production', () => {
    it('logs an error when production runs the sandbox', () => {
      const restoreEnv = withNodeEnv('production');
      const error = jest
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => undefined);
      try {
        service({ ZARINPAL_SANDBOX: 'true' });

        expect(error).toHaveBeenCalledWith(expect.stringContaining('SANDBOX'));
      } finally {
        error.mockRestore();
        restoreEnv();
      }
    });

    it('stays silent when production uses the real gateway', () => {
      const restoreEnv = withNodeEnv('production');
      const error = jest
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => undefined);
      try {
        service({
          ZARINPAL_SANDBOX: 'false',
          ZARINPAL_MERCHANT_ID: 'merchant-sentinel',
        });

        expect(error).not.toHaveBeenCalled();
      } finally {
        error.mockRestore();
        restoreEnv();
      }
    });
  });

  describe('gateway timeouts', () => {
    // Every mock a test installs, so `afterEach` can undo them even when an
    // assertion throws mid-test.
    let restore: () => void = () => undefined;

    afterEach(() => restore());

    function stubFetch(error: unknown) {
      const fetchMock = jest.fn().mockRejectedValue(error);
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

      expect(timeout).toHaveBeenCalledWith(10_000);
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('/payment/request.json'),
        expect.objectContaining({
          signal: expect.any(AbortSignal) as unknown as AbortSignal,
        }),
      );
    });

    it('a verify abort rejects like a network failure', async () => {
      const aborted = new DOMException(
        'The operation was aborted',
        'AbortError',
      );
      const { fetchMock, timeout } = stubFetch(aborted);

      // Verify is retried by the caller, so a timeout must stay a plain
      // rejection: the pending row is kept and the same key is reported.
      await expect(
        service({}).verifyPayment({ amount: 1000, authority: 'A0000001' }),
      ).rejects.toBe(aborted);

      expect(timeout).toHaveBeenCalledWith(10_000);
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('/payment/verify.json'),
        expect.objectContaining({
          signal: expect.any(AbortSignal) as unknown as AbortSignal,
        }),
      );
    });
  });
});
