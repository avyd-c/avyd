import { Transform, Type } from 'class-transformer';
import {
  IsIn,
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
 * Tender methods of the order payment ledger (#310, slice B of #228).
 *
 * This is a different value set from the order-level `OrderPaymentMethod`
 * (`cash|card|credit`, locked at creation for reporting): one order may be
 * tendered by several methods, and `online` only exists here. The Prisma enum
 * `OrderTenderMethod` mirrors this list in the same order.
 */
export const ORDER_TENDER_METHODS = [
  'cash',
  'card',
  'credit',
  'online',
] as const;

export type OrderTenderMethod = (typeof ORDER_TENDER_METHODS)[number];

/**
 * One tender registered against an order (#310).
 *
 * `amount` is in the same integer money unit as `Order.total` (whole Rial).
 * The service caps it at the order's remaining balance (`total` minus the
 * tenders already registered) and rejects the rest with
 * `order.tender_amount_invalid`: there is no change field, so an over-tender
 * is never accepted. Partial tenders are allowed; the order is paid only when
 * the sum of tenders equals its total.
 *
 * `idempotencyKey` is required so a retried request can never charge twice:
 * `(orderId, idempotencyKey)` is unique in the tender ledger and a replay
 * returns the original row. The same key with a different amount or method is
 * a conflict (`order.tender_idempotency_conflict`), not a second tender.
 */
export class RegisterTenderDto {
  @IsNotEmpty()
  @IsUUID('all')
  orderId: string;

  @IsIn([...ORDER_TENDER_METHODS])
  method: OrderTenderMethod;

  /** Whole Rial, positive, at most the order's remaining balance. */
  @IsInt()
  @Min(1)
  // INT4_MAX: `Order.total` and the tender column are 32-bit Int, so a
  // tender that could ever equal a total must be allowed to reach it.
  @Max(2147483647)
  @Type(() => Number)
  amount: number;

  /**
   * Optional gateway/terminal reference for this tender (card-terminal
   * receipt number, ...). Trimmed, stored verbatim when given.
   *
   * Since #311 an `online` tender is written only by the verified payment
   * callback (`POST /order/payment/verify`), never by this route: the service
   * refuses `method: 'online'` with `order.tender_online_requires_verification`
   * so a gateway authority cannot be self-declared as paid.
   */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  gatewayRef?: string;

  /** Client-generated replay key, unique per order. Trimmed; 1–100 chars. */
  @IsNotEmpty()
  @IsString()
  @MaxLength(100)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  idempotencyKey: string;
}
