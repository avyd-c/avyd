import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';

/**
 * One row of a bulk import. Create-shape plus an optional `itemId`: a row
 * without `itemId` creates a new item, a row with one updates that item.
 * `name`/`unit` stay required on every row so a single row DTO covers both
 * paths under the strict global pipe (`whitelist + forbidNonWhitelisted`).
 * A malformed `itemId` is not a DTO error — the service validates ownership
 * per row and reports it as a failed row (`inventory.item_not_found`).
 */
export class ImportInventoryItemDto {
  @IsOptional()
  @IsString()
  itemId?: string;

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

export class ImportInventoryDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(40)
  @ValidateNested({ each: true })
  @Type(() => ImportInventoryItemDto)
  items: ImportInventoryItemDto[];
}
