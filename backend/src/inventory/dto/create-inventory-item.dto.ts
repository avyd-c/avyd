import {
  IsBoolean,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';

export class CreateInventoryItemDto {
  @IsNotEmpty()
  @IsString()
  @MaxLength(120)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  name: string;

  /**
   * Any supported unit (kg, g, liter, ml, عدد, ...). The unit type and the
   * base storage unit are derived from it server-side.
   */
  @IsNotEmpty()
  @IsString()
  unit: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Type(() => Number)
  minStock?: number;

  /** Unit of minStock — defaults to `unit`. */
  @IsOptional()
  @IsString()
  minStockUnit?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsBoolean()
  @Transform(
    ({ value }: { value: unknown }) => value === true || value === 'true',
  )
  allowNegative?: boolean;
}
