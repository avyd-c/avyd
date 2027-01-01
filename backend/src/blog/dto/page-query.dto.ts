import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

/** A single page number for the public lists (fixed page size server-side). */
export class PageQueryDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100000)
  @Type(() => Number)
  page?: number;

  get pageNumber(): number {
    return this.page ?? 1;
  }
}
