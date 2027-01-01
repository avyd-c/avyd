import { Transform } from 'class-transformer';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { ArticleActionDto } from './article-action.dto';

function trim(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

/**
 * Publish payload. The optional idempotency key makes a retried publish a
 * no-op replay instead of a second version bump.
 */
export class PublishArticleDto extends ArticleActionDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  @Transform(({ value }: { value: unknown }) => trim(value))
  idempotencyKey?: string;
}
