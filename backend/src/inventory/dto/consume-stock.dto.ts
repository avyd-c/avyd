import {
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { Type } from 'class-transformer';
import { TRANSACTION_TYPES } from '../inventory.constants';

const OUT_TYPES = ['STOCK_OUT', 'WASTE', 'RETURN', 'TRANSFER'] as const;

export class ConsumeStockDto {
  @IsNotEmpty()
  @IsString()
  itemId: string;

  @IsNotEmpty()
  @IsNumber()
  @Type(() => Number)
  qty: number;

  @IsNotEmpty()
  @IsString()
  unit: string;

  @IsNotEmpty()
  @IsString()
  @IsIn(OUT_TYPES as unknown as string[])
  type: (typeof OUT_TYPES)[number];

  @IsOptional()
  @IsString()
  @MaxLength(120)
  referenceType?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  referenceId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export { TRANSACTION_TYPES };
