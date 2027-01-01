import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

/** Sitemap paging: page defaults to 1, pageSize to the 500 cap. */
export class PublicSitemapQueryDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100000)
  @Type(() => Number)
  page?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(500)
  @Type(() => Number)
  pageSize?: number;

  get pageNumber(): number {
    return this.page ?? 1;
  }

  get pageSizeValue(): number {
    return this.pageSize ?? 500;
  }
}
