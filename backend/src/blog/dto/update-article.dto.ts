import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { BLOG_INDEXING_POLICIES } from '../blog.constants';

function trim(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

/**
 * Article update: creates a NEW working revision (existing revisions are
 * immutable). Omitted fields inherit from the current working revision;
 * `null` on the nullable fields (`coverAssetId`, `seoTitle`,
 * `seoDescription`, `noindexReason`) clears them. `expectedVersion` is the
 * optimistic-lock token of BlogPost.version.
 */
export class UpdateArticleDto {
  @IsInt()
  @Min(1)
  @Type(() => Number)
  expectedVersion: number;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  @Transform(({ value }: { value: unknown }) => trim(value))
  title?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  @Transform(({ value }: { value: unknown }) => trim(value))
  excerpt?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200000)
  bodyMarkdown?: string;

  @IsOptional()
  @IsUUID('all')
  primaryCategoryId?: string;

  @IsOptional()
  @IsUUID('all')
  authorProfileId?: string;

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
  seoTitle?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Transform(({ value }: { value: unknown }) => trim(value))
  seoDescription?: string | null;

  @IsOptional()
  @IsIn([...BLOG_INDEXING_POLICIES])
  indexingPolicy?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Transform(({ value }: { value: unknown }) => trim(value))
  noindexReason?: string | null;
}
