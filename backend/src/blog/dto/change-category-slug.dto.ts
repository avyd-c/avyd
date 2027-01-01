import { Transform } from 'class-transformer';
import {
  IsNotEmpty,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { BLOG_SLUG_PATTERN } from '../blog-slug';

function trim(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

/**
 * Category slug change. Categories carry no version column, so there is no
 * optimistic lock here — publisher authority is the gate.
 */
export class ChangeCategorySlugDto {
  @IsNotEmpty()
  @IsString()
  @MaxLength(80)
  @Matches(BLOG_SLUG_PATTERN, { message: 'blog.slug_invalid' })
  @Transform(({ value }: { value: unknown }) => trim(value))
  slug: string;

  @IsNotEmpty()
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  @Transform(({ value }: { value: unknown }) => trim(value))
  reason: string;
}
