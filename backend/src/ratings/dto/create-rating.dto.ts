import { Transform, Type } from 'class-transformer';
import {
  IsInt,
  IsUUID,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

function trim(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

export class CreateRatingDto {
  /** Menu item being rated. */
  @IsNotEmpty()
  @IsUUID('all')
  itemId: string;

  /** Anonymous device identifier — one rating per (itemId, deviceId), upsert semantics. */
  @IsNotEmpty()
  @IsString()
  @MaxLength(128)
  @Transform(({ value }: { value: unknown }) => trim(value))
  deviceId: string;

  /** Star score, 1 to 5 inclusive. */
  @IsInt()
  @Min(1)
  @Max(5)
  @Type(() => Number)
  stars: number;

  /** Optional review text. Absent means no written review. */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Transform(({ value }: { value: unknown }) => trim(value))
  comment?: string;
}
