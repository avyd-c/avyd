import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsNotEmpty,
  IsNumber,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';

function trim(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

export class ItemOptionDto {
  @IsNotEmpty()
  @IsString()
  @MaxLength(80)
  @Transform(({ value }: { value: unknown }) => trim(value))
  name: string;

  /**
   * Rial added to the item base price when the customer picks this option.
   * Same numeric convention as `Item.price`: a non-negative number, never an
   * int-only check. The client never sends this on orders — the server
   * resolves it from the stored group by name match.
   */
  @IsNumber()
  @Min(0)
  @Type(() => Number)
  priceDelta: number;
}

export class ItemOptionGroupDto {
  @IsNotEmpty()
  @IsString()
  @MaxLength(80)
  @Transform(({ value }: { value: unknown }) => trim(value))
  name: string;

  /**
   * True = the customer must pick exactly one option from this group.
   * Multipart forms deliver booleans as strings, hence the coercion.
   */
  @IsBoolean()
  @Transform(
    ({ value }: { value: unknown }) => value === true || value === 'true',
  )
  required: boolean;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => ItemOptionDto)
  options: ItemOptionDto[];
}
