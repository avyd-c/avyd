import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface ZibalRequestResult {
  trackId: string;
}

export interface ZibalVerifyResult {
  code: number;
  refId: string | number;
  cardNumber?: string;
  amount?: number;
}

/** Zibal's official test merchant: used when `ZIBAL_MERCHANT_ID` is unset. */
export const ZIBAL_TEST_MERCHANT = 'zibal';

// Zibal is a plain HTTP API, so a hung gateway would pin the Fastify request
// open until the OS TCP timeout. Both calls are bounded to ten seconds; an
// abort rejects the fetch exactly like a network failure.
const REQUEST_TIMEOUT_MS = 10_000;

const REQUEST_URL = 'https://gateway.zibal.ir/v1/request';
const VERIFY_URL = 'https://gateway.zibal.ir/v1/verify';

/**
 * Thin wrapper around the Zibal v1 REST API. Uses the global `fetch`
 * available in Node 22. Reads configuration from env:
 *   ZIBAL_MERCHANT_ID (empty/absent falls back to the Zibal test merchant
 *   `zibal`; production requires a real merchant id),
 *   ZIBAL_CALLBACK_URL is NOT used here — callers pass the callback URL.
 *
 * Amounts crossing this boundary are Toman (the app's money unit); Zibal
 * charges in Rials, so every amount is multiplied by 10 on the way out.
 */
@Injectable()
export class ZibalService {
  private readonly logger = new Logger(ZibalService.name);

  constructor(private readonly config: ConfigService) {
    // The test merchant accepts its own verify as paid, so a production
    // process left on it would activate paid plans without a real charge.
    // Log loudly instead of throwing: the running stack must keep serving
    // (preflight blocks a new production deploy, #4).
    if (process.env.NODE_ENV === 'production' && this.isTestMerchant) {
      this.logger.error(
        'Zibal is using the test merchant (ZIBAL_MERCHANT_ID is empty or unset) with NODE_ENV=production: the test merchant verify counts as paid and activates paid plans for free. Set a real ZIBAL_MERCHANT_ID.',
      );
    }
  }

  get merchantId(): string {
    return (
      (this.config.get<string>('ZIBAL_MERCHANT_ID') ?? '').trim() ||
      ZIBAL_TEST_MERCHANT
    );
  }

  get isTestMerchant(): boolean {
    return this.merchantId === ZIBAL_TEST_MERCHANT;
  }

  get startPayUrl(): string {
    return 'https://gateway.zibal.ir/start/';
  }

  async requestPayment(params: {
    amount: number; // Toman
    callbackUrl: string;
    description: string;
    orderId?: string;
  }): Promise<ZibalRequestResult> {
    const res = await fetch(REQUEST_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        merchant: this.merchantId,
        amount: Math.round(params.amount * 10), // Zibal works in Rials
        callbackUrl: params.callbackUrl,
        description: params.description,
        ...(params.orderId ? { orderId: params.orderId } : {}),
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error('zibal_http_error');
    const json = (await res.json()) as {
      trackId?: string | number | null;
      result?: number;
      message?: string;
    };
    if (json?.result !== 100 || json?.trackId == null) {
      throw new Error(`zibal_request_failed:${json?.result}`);
    }
    return { trackId: String(json.trackId) };
  }

  async verifyPayment(params: { trackId: string }): Promise<ZibalVerifyResult> {
    const res = await fetch(VERIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        merchant: this.merchantId,
        trackId: Number(params.trackId),
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error('zibal_http_error');
    const json = (await res.json()) as {
      result?: number;
      refNumber?: string | number;
      cardNumber?: string;
      amount?: number;
    };
    return {
      code: json?.result ?? 0,
      refId: json?.refNumber ?? '',
      cardNumber: json?.cardNumber,
      amount: json?.amount,
    };
  }
}
