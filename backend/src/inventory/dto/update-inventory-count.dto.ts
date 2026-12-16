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

/** A counted quantity for one existing line, in `unit` (default: base). */
export class InventoryCountLineUpdateDto {
  @IsUUID('all')
  lineId: string;

  @IsNumber()
  @Min(0)
  @Type(() => Number)
  countedQty: number;

  @ValidateIf((line: InventoryCountLineUpdateDto) => line.unit !== undefined)
  @IsString()
  @MaxLength(20)
  unit?: string;
}

/**
 * Edit of one draft stock count (#204). Omitted fields stay untouched.
 * Optional fields use `ValidateIf` (never `IsOptional`) so an explicit `null`
 * still fails its type check instead of reaching a non-nullable column.
 */
export class UpdateInventoryCountDto {
  @IsUUID('all')
  countId: string;

  @ValidateIf((dto: UpdateInventoryCountDto) => dto.notes !== undefined)
  @IsString()
  @MaxLength(500)
  notes?: string;

  @ValidateIf((dto: UpdateInventoryCountDto) => dto.lines !== undefined)
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => InventoryCountLineUpdateDto)
  lines?: InventoryCountLineUpdateDto[];
}
