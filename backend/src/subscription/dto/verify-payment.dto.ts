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
 * time). Mirrored from the order payment DTO so a mangled or hand-typed
 * callback link is rejected identically on both flows.
 */
export const SUBSCRIPTION_TRACK_ID_PATTERN = /^\d+$/;

/** Defensive bound: a trackId is a short numeric token, not a document. */
export const SUBSCRIPTION_TRACK_ID_MAX_LENGTH = 32;

/**
 * The callback parameters exactly as Zibal sends them: `trackId` identifies
 * the purchase (unique lookup on the subscription row), `success` is `1`
 * when the gateway says the payment succeeded and `0` when the customer
 * cancelled or it failed. The gateway's own verify call is the authority in
 * both cases: `success=1` alone never activates a plan.
 *
 * `success` stays optional because the verify call, not the query string,
 * decides whether money was captured: a dropped `success` must not lose a
 * real payment. `status` is Zibal's numeric result code, kept for parity
 * with the order callback shape; `orderId` is the merchant-supplied order
 * reference echoed back, never trusted as the lookup key.
 */
export class VerifyPaymentDto {
  @IsNotEmpty()
  @IsString()
  @MaxLength(SUBSCRIPTION_TRACK_ID_MAX_LENGTH)
  @Matches(SUBSCRIPTION_TRACK_ID_PATTERN)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  trackId: string;

  @IsOptional()
  @IsIn(['0', '1'])
  @Transform(({ value }: { value: unknown }) =>
    // An empty query value (`?success=`) means "not sent": a dropped
    // parameter must verify like absent instead of failing validation and
    // losing a payment the gateway already captured.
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
