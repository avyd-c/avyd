import { Transform, Type } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsString,
  Matches,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { BLOG_SLUG_PATTERN } from '../blog-slug';

function trim(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

/** Article slug change: the old active slug becomes history (redirect). */
export class ChangeSlugDto {
  @IsNotEmpty()
  @IsString()
  @MaxLength(80)
  @Matches(BLOG_SLUG_PATTERN, { message: 'blog.slug_invalid' })
  @Transform(({ value }: { value: unknown }) => trim(value))
  slug: string;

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
