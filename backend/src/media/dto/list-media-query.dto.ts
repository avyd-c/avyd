import { Transform } from 'class-transformer';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationQueryDto } from 'src/common/dto/pagination.dto';

/**
 * Query for `GET /media` — the caller's own files, newest first.
 *
 * The global `ValidationPipe` runs `whitelist + forbidNonWhitelisted +
 * transform`, so this class is the complete set of accepted query params:
 * anything else (`?sort=`, `?folder=`, a stray cache-buster) is a 400. Add a
 * new filter here before the service may read it.
 *
 * Bounds live here, not in the repository: `page`/`limit` outside
 * `PaginationQueryDto` are a 400 instead of a silently clamped page.
 */
export class ListMediaQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  search?: string;
}
