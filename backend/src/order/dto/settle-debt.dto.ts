import { Type } from 'class-transformer';
import { IsInt, IsUUID, IsNotEmpty, Max, Min } from 'class-validator';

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
}
