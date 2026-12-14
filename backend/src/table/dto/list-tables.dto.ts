import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto';

/** One page of the tenant's tables, optionally narrowed. */
export class ListTablesDto extends PaginationQueryDto {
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

  /** Only tables grouped under this floor section. */
  @IsOptional()
  @IsUUID('all')
  floorSectionId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  search?: string;
}
