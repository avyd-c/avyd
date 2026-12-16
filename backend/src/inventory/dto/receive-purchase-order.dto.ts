import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

/** One line of a delivery: how much of an ordered line actually arrived. */
export class ReceivePurchaseOrderLineDto {
  @IsUUID('all')
  purchaseOrderItemId: string;

  /** In the ordered line's unit; never more than what is still open. */
  @IsNumber()
  @Min(0.000001)
  @Type(() => Number)
  qty: number;

  @IsOptional()
  @IsDateString()
  expiryDate?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  batchNumber?: string;
}

/**
 * One delivery against a purchase order (#204).
 *
 * `idempotencyKey` identifies the physical delivery: re-sending the same key
 * returns the first call's result and writes no second stock movement, so a
 * retried request after a timeout can never double stock.
 */
export class ReceivePurchaseOrderDto {
  @IsUUID('all')
  purchaseOrderId: string;

  @IsNotEmpty()
  @IsString()
  @MaxLength(100)
  idempotencyKey: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => ReceivePurchaseOrderLineDto)
  items: ReceivePurchaseOrderLineDto[];
}
