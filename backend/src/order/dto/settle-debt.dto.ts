import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  IsNotEmpty,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

/** Methods a debt settlement may be taken by; `credit` is what created the debt. */
export const SETTLE_DEBT_METHODS = ['cash', 'card'] as const;

export type SettleDebtMethod = (typeof SETTLE_DEBT_METHODS)[number];

export class SettleDebtDto {
  @IsNotEmpty()
  @IsUUID('all')
  orderId: string;

  /**
   * Rial amount applied against the outstanding balance. Whole rials only —
   * the ledger never stores fractional money.
   */
  @IsInt()
  @Min(1)
  @Max(1000000000)
  @Type(() => Number)
  amount: number;

  /**
   * How the money was taken. Optional for backward compatibility: clients
   * that predate the payment ledger (mobile) send no method and the settle
   * is recorded with `null`, exactly as before this field existed.
   */
  @IsOptional()
  @IsIn([...SETTLE_DEBT_METHODS])
  method?: SettleDebtMethod;

  /**
   * Client-generated replay key, unique per order. Optional: a retry with
   * the same key and amount returns the original payment instead of paying
   * twice; the same key with a different amount is a 409. Trimmed, and a
   * blank value is treated as no key at all.
   */
  @IsOptional()
  @IsString()
  @MaxLength(80)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() || undefined : value,
  )
  idempotencyKey?: string;
}
