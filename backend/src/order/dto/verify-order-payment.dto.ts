import { Transform } from 'class-transformer';
import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';

/**
 * `Status` values Zarinpal appends to the callback URL (#311).
 *
 * `OK` means the gateway says the payment succeeded, `NOK` that the customer
 * cancelled or it failed. The gateway's own verify call is the authority in
 * both cases: `OK` alone never marks an order paid.
 */
export const ORDER_PAYMENT_CALLBACK_STATUSES = ['OK', 'NOK'] as const;

export type OrderPaymentCallbackStatus =
  (typeof ORDER_PAYMENT_CALLBACK_STATUSES)[number];

/**
 * Zarinpal authorities are URL-safe tokens. Mirrored from
 * `frontend/src/features/subscription/payment-callback.ts` so a mangled or
 * hand-typed link is rejected identically on both sides.
 */
export const ORDER_PAYMENT_AUTHORITY_PATTERN = /^[A-Za-z0-9._~-]+$/;

/** Defensive bound: an authority is a short token, not a document. */
export const ORDER_PAYMENT_AUTHORITY_MAX_LENGTH = 128;

/**
 * The callback parameters exactly as Zarinpal sends them (#311): capitalised
 * `Authority` and `Status`. The order is identified by `Authority` alone
 * (unique lookup on the payment intent) — a client-supplied order id is never
 * trusted and is not part of this DTO.
 *
 * `Status` stays optional because the gateway verify call, not the query
 * string, decides whether money was captured: a dropped `Status` must not
 * lose a real payment. When present it only allows the two gateway values.
 */
export class VerifyOrderPaymentDto {
  @IsNotEmpty()
  @IsString()
  @MaxLength(ORDER_PAYMENT_AUTHORITY_MAX_LENGTH)
  @Matches(ORDER_PAYMENT_AUTHORITY_PATTERN)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  Authority: string;

  @IsOptional()
  @IsIn([...ORDER_PAYMENT_CALLBACK_STATUSES])
  @Transform(({ value }: { value: unknown }) =>
    // An empty query value (`?Status=`) means "not sent": the frontend passes
    // '' when the gateway dropped it, and it must verify like OK instead of
    // failing validation and losing a real payment.
    typeof value === 'string' ? value.trim() || undefined : value,
  )
  Status?: OrderPaymentCallbackStatus;
}
