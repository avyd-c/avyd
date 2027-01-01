import { Transform } from 'class-transformer';
import {
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { BLOG_CATEGORY_STATES } from '../blog.constants';

function trim(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

/** Category fields only — the slug changes through change-slug. */
export class UpdateCategoryDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  @Transform(({ value }: { value: unknown }) => trim(value))
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  @Transform(({ value }: { value: unknown }) => trim(value))
  description?: string;

  @IsOptional()
  @IsIn([...BLOG_CATEGORY_STATES])
  state?: string;
}
