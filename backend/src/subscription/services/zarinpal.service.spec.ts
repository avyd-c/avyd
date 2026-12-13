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
});
