import { IsBoolean, IsOptional, IsString, MaxLength } from 'class-validator';
import { Transform } from 'class-transformer';
import { PaginationQueryDto } from '../../common/dto/pagination.dto';

/**
 * One page of the owner's customers, optionally narrowed by a term that
 * matches the phone or the name.
 *
 * `hasDebt=true` keeps only customers with an open balance (a live debt row
 * whose paid amount is below its frozen total), so the dashboard's
 * «فقط بدهکارها» chip is a server-side filter, never a page-local guess.
 *
 * `archived=true` lists only soft-deleted customers (the archive view);
 * absent or false keeps the live list, exactly as before.
 */
export class ListCustomersDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  search?: string;

  @IsOptional()
  @IsBoolean()
  @Transform(({ value }: { value: unknown }) =>
    value === true || value === 'true'
      ? true
      : value === false || value === 'false'
        ? false
        : value,
  )
  hasDebt?: boolean;

  @IsOptional()
  @IsBoolean()
  @Transform(({ value }: { value: unknown }) =>
    value === true || value === 'true'
      ? true
      : value === false || value === 'false'
        ? false
        : value,
  )
  archived?: boolean;
}
