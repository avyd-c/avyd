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

/**
 * One ordered line (#204): the inventory item, the quantity in the supplier's
 * unit and the price of ONE such unit — the exact vocabulary of StockInDto, so
 * receiving can hand it straight to the stock-in path.
 */
export class PurchaseOrderLineDto {
  @IsUUID('all')
  itemId: string;

  @IsNumber()
  @Min(0.000001)
  @Type(() => Number)
  qty: number;

  @IsNotEmpty()
  @IsString()
  @MaxLength(20)
  unit: string;

  /** Price per ONE `unit`, not per base unit. */
  @IsNumber()
  @Min(0)
  @Type(() => Number)
  unitPrice: number;
}

/** A draft purchase order with at least one line (#204). */
export class CreatePurchaseOrderDto {
  @IsUUID('all')
  supplierId: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => PurchaseOrderLineDto)
  items: PurchaseOrderLineDto[];

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;

  @IsOptional()
  @IsDateString()
  expectedAt?: string;
}
