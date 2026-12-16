import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto';

/** One page of the tenant's stations, optionally narrowed to a state. */
export class ListStationsDto extends PaginationQueryDto {
  /** `true`/`false` as a query string; omitted lists both states. */
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => {
    // Only the two wire spellings become a boolean: anything else stays as it
    // arrived so @IsBoolean rejects it instead of silently reading `false`.
    if (value === true || value === 'true') return true;
    if (value === false || value === 'false') return false;
    return value;
  })
  @IsBoolean()
  isActive?: boolean;
}
