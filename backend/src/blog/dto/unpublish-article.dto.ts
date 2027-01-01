import { Transform, Type } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

function trim(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

/** Unpublish payload: optimistic lock plus the editorial reason. */
export class UnpublishArticleDto {
  @IsInt()
  @Min(1)
  @Type(() => Number)
  expectedVersion: number;

  @IsNotEmpty()
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  @Transform(({ value }: { value: unknown }) => trim(value))
  reason: string;
}
