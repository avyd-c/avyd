import { Transform } from 'class-transformer';
import {
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { BLOG_SLUG_PATTERN } from '../blog-slug';

function trim(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

export class CreateCategoryDto {
  @IsNotEmpty()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  @Transform(({ value }: { value: unknown }) => trim(value))
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  @Transform(({ value }: { value: unknown }) => trim(value))
  description?: string;

  @IsNotEmpty()
  @IsString()
  @MaxLength(80)
  @Matches(BLOG_SLUG_PATTERN, { message: 'blog.slug_invalid' })
  @Transform(({ value }: { value: unknown }) => trim(value))
  slug: string;
}
