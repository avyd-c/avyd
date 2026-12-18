import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface ZarinpalRequestResult {
  authority: string;
  feeType?: string;
  fee?: number;
}

export interface ZarinpalVerifyResult {
  code: number;
  refId: string | number;
  cardHash?: string;
  cardPan?: string;
  feeType?: string;
  fee?: number;
}

// Zarinpal is a plain HTTP API, so a hung gateway would pin the Fastify request
// open until the OS TCP timeout. Both calls are bounded to ten seconds; an
// abort rejects the fetch exactly like a network failure.
const REQUEST_TIMEOUT_MS = 10_000;

/**
 * Thin wrapper around the Zarinpal v4 REST API. Uses the global `fetch`
 * available in Node 22. Reads configuration from env:
 *   ZARINPAL_SANDBOX (dev-only; production MUST be false),
 *   ZARINPAL_MERCHANT_ID (production needs a real one; sandbox falls back to
 *   the Zarinpal test merchant),
 *   ZARINPAL_CALLBACK_URL is NOT used here — callers pass the callback URL.
 */
@Injectable()
export class ZarinpalService {
  private readonly logger = new Logger(ZarinpalService.name);

  constructor(private readonly config: ConfigService) {
    // A sandbox gateway accepts its own verify() as paid, so a production
    // process left in sandbox would activate paid plans without a real charge.
    // Log loudly instead of throwing: the running stack must keep serving
    // (preflight blocks a new production deploy, #4).
    if (process.env.NODE_ENV === 'production' && this.isSandbox) {
      this.logger.error(
        'Zarinpal is in SANDBOX with NODE_ENV=production: sandbox verify() counts as paid and activates paid plans for free. Set ZARINPAL_SANDBOX=false and a real ZARINPAL_MERCHANT_ID.',
      );
    }
  }

  private get merchantId(): string {
    return (
      this.config.get<string>('ZARINPAL_MERCHANT_ID') ||
      '00000000-0000-0000-0000-000000000000'
    );
  }

  private get isSandbox(): boolean {
    const v = this.config.get<string>('ZARINPAL_SANDBOX');
    return v === undefined || v === null || v === '' || v === 'true';
  }

  private get apiBase(): string {
    return this.isSandbox
      ? 'https://sandbox.zarinpal.com/pg/v4'
      : 'https://api.zarinpal.com/pg/v4';
  }

  get startPayUrl(): string {
    return this.isSandbox
      ? 'https://sandbox.zarinpal.com/pg/StartPay/'
      : 'https://www.zarinpal.com/pg/StartPay/';
  }

  async requestPayment(params: {
    amount: number; // Toman
    callbackUrl: string;
    description: string;
  }): Promise<ZarinpalRequestResult> {
    const res = await fetch(`${this.apiBase}/payment/request.json`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        merchant_id: this.merchantId,
        amount: Math.round(params.amount * 10), // Zarinpal works in Rials
        callback_url: params.callbackUrl,
        description: params.description,
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error('zarinpal_http_error');
    const json = (await res.json()) as {
      data?: {
        code?: number;
        authority?: string;
        fee_type?: string;
        fee?: number;
        errors?: { code?: string };
      };
      errors?: { code?: string };
    };
    const data = json?.data ?? {};
    if (data.code !== 100 || !data.authority) {
      throw new Error(
        `zarinpal_request_failed:${data.code ?? json?.errors?.code ?? ''}`,
      );
    }
    return { authority: data.authority, feeType: data.fee_type, fee: data.fee };
  }

  async verifyPayment(params: {
    amount: number; // Toman
    authority: string;
  }): Promise<ZarinpalVerifyResult> {
    const res = await fetch(`${this.apiBase}/payment/verify.json`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        merchant_id: this.merchantId,
        amount: Math.round(params.amount * 10),
        authority: params.authority,
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error('zarinpal_http_error');
    const json = (await res.json()) as {
      data?: {
        code?: number;
        ref_id?: string | number;
        card_hash?: string;
        card_pan?: string;
        fee_type?: string;
        fee?: number;
      };
    };
    const data = json?.data ?? {};
    return {
      code: data.code ?? 0,
      refId: data.ref_id ?? '',
      cardHash: data.card_hash,
      cardPan: data.card_pan,
      feeType: data.fee_type,
      fee: data.fee,
    };
  }
}
