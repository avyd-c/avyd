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
 * Zibal trackIds are numeric (a long integer the gateway mints at request
 * time). Mirrored from the subscription payment DTO so a mangled or
 * hand-typed callback link is rejected identically on both flows.
 */
export const ORDER_PAYMENT_TRACK_ID_PATTERN = /^\d+$/;

/** Defensive bound: a trackId is a short numeric token, not a document. */
export const ORDER_PAYMENT_TRACK_ID_MAX_LENGTH = 32;

/**
 * The callback parameters exactly as Zibal sends them (#311): `trackId`
 * identifies the payment, `success` is `1` when the gateway says the
 * payment succeeded and `0` when the customer cancelled or it failed. The
 * order is identified by `trackId` alone (unique lookup on the payment
 * intent) — a client-supplied order id is never trusted as the lookup key;
 * `orderId` is accepted only as the gateway's echoed merchant reference.
 *
 * `success` stays optional because the gateway verify call, not the query
 * string, decides whether money was captured: a dropped `success` must not
 * lose a real payment. When present it only allows the two gateway values.
 * `status` is Zibal's numeric result code and is advisory only.
 */
export class VerifyOrderPaymentDto {
  @IsNotEmpty()
  @IsString()
  @MaxLength(ORDER_PAYMENT_TRACK_ID_MAX_LENGTH)
  @Matches(ORDER_PAYMENT_TRACK_ID_PATTERN)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  trackId: string;

  @IsOptional()
  @IsIn(['0', '1'])
  @Transform(({ value }: { value: unknown }) =>
    // An empty query value (`?success=`) means "not sent": the frontend
    // forwards it verbatim, and it must verify like absent instead of
    // failing validation and losing a real payment.
    typeof value === 'string' ? value.trim() || undefined : value,
  )
  success?: string;

  @IsOptional()
  @IsString()
  @Matches(/^-?\d+$/)
  @MaxLength(8)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() || undefined : value,
  )
  status?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  orderId?: string;
}
