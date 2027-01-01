import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { BLOG_POST_STATES } from '../blog.constants';

function trim(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

/** Admin article list paging/filtering. Page size defaults to 20, max 50. */
export class AdminListArticlesDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100000)
  @Type(() => Number)
  page?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(50)
  @Type(() => Number)
  pageSize?: number;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  @Transform(({ value }: { value: unknown }) => trim(value))
  search?: string;

  @IsOptional()
  @IsIn([...BLOG_POST_STATES])
  state?: string;

  get pageNumber(): number {
    return this.page ?? 1;
  }

  get pageSizeValue(): number {
    return this.pageSize ?? 20;
  }
}
