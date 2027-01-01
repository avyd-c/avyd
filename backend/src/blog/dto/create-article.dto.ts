import { Transform } from 'class-transformer';
import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { BLOG_SLUG_PATTERN } from '../blog-slug';
import { BLOG_INDEXING_POLICIES } from '../blog.constants';

function trim(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

/**
 * Article creation: the slug, the first revision's content and its
 * category/author/media references. `coverAssetId: null` is accepted and
 * means "no cover"; `indexingPolicy: 'index'` clears any reason.
 */
export class CreateArticleDto {
  @IsNotEmpty()
  @IsString()
  @MaxLength(80)
  @Matches(BLOG_SLUG_PATTERN, { message: 'blog.slug_invalid' })
  @Transform(({ value }: { value: unknown }) => trim(value))
  slug: string;

  @IsNotEmpty()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  @Transform(({ value }: { value: unknown }) => trim(value))
  title: string;

  @IsNotEmpty()
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  @Transform(({ value }: { value: unknown }) => trim(value))
  excerpt: string;

  /** Markdown body. Not trimmed: leading structure is content. */
  @IsNotEmpty()
  @IsString()
  @MinLength(1)
  @MaxLength(200000)
  bodyMarkdown: string;

  @IsUUID('all')
  primaryCategoryId: string;

  @IsUUID('all')
  authorProfileId: string;

  @IsOptional()
  @IsUUID('all')
  coverAssetId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  @Transform(({ value }: { value: unknown }) => trim(value))
  coverAlt?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  @Transform(({ value }: { value: unknown }) => trim(value))
  seoTitle?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Transform(({ value }: { value: unknown }) => trim(value))
  seoDescription?: string;

  @IsOptional()
  @IsIn([...BLOG_INDEXING_POLICIES])
  indexingPolicy?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Transform(({ value }: { value: unknown }) => trim(value))
  noindexReason?: string;
}
