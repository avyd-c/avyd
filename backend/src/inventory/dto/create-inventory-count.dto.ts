import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsNumber,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

/**
 * One item of a new stock count (#204). `countedQty` is optional at creation:
 * a count may be opened and filled in later. `unit` defaults to the item's
 * base unit and must be convertible to it; everything is stored in base
 * units. A count of zero is valid ("nothing on the shelf").
 */
export class InventoryCountLineDto {
  @IsUUID('all')
  itemId: string;

  @ValidateIf((line: InventoryCountLineDto) => line.countedQty !== undefined)
  @IsNumber()
  @Min(0)
  @Type(() => Number)
  countedQty?: number;

  @ValidateIf((line: InventoryCountLineDto) => line.unit !== undefined)
  @IsString()
  @MaxLength(20)
  unit?: string;
}

/** A draft stock count with at least one line (#204). */
export class CreateInventoryCountDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => InventoryCountLineDto)
  lines: InventoryCountLineDto[];

  @ValidateIf((dto: CreateInventoryCountDto) => dto.notes !== undefined)
  @IsString()
  @MaxLength(500)
  notes?: string;
}
