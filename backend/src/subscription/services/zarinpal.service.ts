import { Injectable } from '@nestjs/common';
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

/**
 * Thin wrapper around the Zarinpal v4 REST API, pinned to the SANDBOX in
 * this iteration (no production switch). Uses the global `fetch` available
 * in Node 22. Reads configuration from env:
 *   ZARINPAL_MERCHANT_ID (defaults to the Zarinpal sandbox test merchant),
 *   ZARINPAL_CALLBACK_URL is NOT used here — callers pass the callback URL.
 */
@Injectable()
export class ZarinpalService {
  constructor(private readonly config: ConfigService) {}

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
