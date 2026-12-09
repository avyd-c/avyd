import {
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { Type } from 'class-transformer';

/**
 * Signed correction. Positive delta adds stock (new batch at `unitCost`,
 * default 0); negative delta consumes via FIFO as ADJUSTMENT.
 */
export class AdjustStockDto {
  @IsNotEmpty()
  @IsString()
  itemId: string;

  @IsNotEmpty()
  @IsNumber()
  @Type(() => Number)
  delta: number;

  @IsNotEmpty()
  @IsString()
  unit: string;

  /** Cost per `unit` for positive deltas. */
  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  unitCost?: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}
