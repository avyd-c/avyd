import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

/** One kitchen station to edit (#203); omitted fields keep their value. */
export class UpdateStationDto {
  @IsNotEmpty()
  @IsUUID('all')
  id: string;

  // MinLength runs on the TRIMMED value (Transform runs before validation),
  // so a blank name can never rename a station to ''.
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  name?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10_000)
  @Type(() => Number)
  sortOrder?: number;
}
