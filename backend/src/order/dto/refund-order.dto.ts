import { Type } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

/**
 * One refund against an order (#198).
 *
 * `amount` is the money returned by this call, in whole Toman. The service
 * caps it at the order's refundable balance (paid minus already refunded) and
 * rejects the rest with `order.refund_amount_invalid`.
 *
 * `idempotencyKey` is required so a retried request can never refund twice:
 * `(orderId, idempotencyKey)` is unique in the refund ledger and a replay
 * returns the original row instead of writing a second one. The same key with
 * a different amount is a conflict (`order.refund_idempotency_conflict`), not
 * a second refund.
 */
export class RefundOrderDto {
  @IsNotEmpty()
  @IsUUID('all')
  orderId: string;

  /** Toman amount for this refund. Whole Toman only. */
  @IsInt()
  @Min(1)
  @Max(1000000000)
  @Type(() => Number)
  amount: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;

  /** Client-generated replay key, unique per order. */
  @IsNotEmpty()
  @IsString()
  @MaxLength(100)
  idempotencyKey: string;
}
