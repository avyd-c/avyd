import { Transform, Type } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsString,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';

function trim(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

/** One named area of the dining room ("سالن اصلی", "تراس"). */
export class CreateFloorSectionDto {
  @IsNotEmpty({ message: 'table.floor_section_name_required' })
  @IsString()
  @MaxLength(80)
  @Transform(({ value }: { value: unknown }) => trim(value))
  name: string;

  /** Display order inside the tenant; lower comes first. Omitted means 0. */
  @ValidateIf((dto: CreateFloorSectionDto) => dto.sortOrder !== undefined)
  @IsInt()
  @Min(0)
  @Type(() => Number)
  sortOrder?: number;
}
