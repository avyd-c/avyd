import { Transform, Type } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';

function trim(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

/** `POST /table/floor-section/update`: the target id plus the fields to change. */
export class UpdateFloorSectionDto {
  @IsUUID('all')
  id: string;

  @ValidateIf((dto: UpdateFloorSectionDto) => dto.name !== undefined)
  @IsNotEmpty({ message: 'table.floor_section_name_required' })
  @IsString()
  @MaxLength(80)
  @Transform(({ value }: { value: unknown }) => trim(value))
  name?: string;

  @ValidateIf((dto: UpdateFloorSectionDto) => dto.sortOrder !== undefined)
  @IsInt()
  @Min(0)
  @Type(() => Number)
  sortOrder?: number;
}
