import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

/** One kitchen station to create (#203). */
export class CreateStationDto {
  /** Human name of the prep area; unique per business (trimmed). */
  @IsNotEmpty()
  @IsString()
  @MaxLength(60)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  name: string;

  /** Omitted means active: a new station is usable immediately. */
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  /** Display position on the kitchen board; lower comes first. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10_000)
  @Type(() => Number)
  sortOrder?: number;
}
