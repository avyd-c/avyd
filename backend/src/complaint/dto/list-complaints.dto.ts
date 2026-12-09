import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationQueryDto } from 'src/common/dto/pagination.dto';
import { COMPLAINT_STATUSES, COMPLAINT_TYPES } from '../complaint-status';

export class ListComplaintsDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn([...COMPLAINT_STATUSES])
  status?: string;

  @IsOptional()
  @IsIn([...COMPLAINT_TYPES])
  type?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  search?: string;
}
