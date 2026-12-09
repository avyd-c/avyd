import {
  IsOptional,
  IsString,
  IsDateString,
  MaxLength,
  IsUUID,
  IsIn,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { PaginationQueryDto } from 'src/common/dto/pagination.dto';
import { ORDER_STATUSES, ORDER_TYPES } from '../order-status';

export class ListAdminOrdersDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn([...ORDER_STATUSES])
  status?: string;

  @IsOptional()
  @IsIn([...ORDER_TYPES])
  type?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  search?: string;

  @IsOptional()
  @IsUUID('all')
  userId?: string;

  @IsOptional()
  @IsUUID('all')
  ownerId?: string;

  @IsOptional()
  @IsUUID('all')
  restaurantId?: string;

  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;

  @IsOptional()
  @IsDateString()
  dateFrom?: string;

  @IsOptional()
  @IsDateString()
  dateTo?: string;

  @IsOptional()
  @IsDateString()
  startDate?: string;

  @IsOptional()
  @IsDateString()
  endDate?: string;
}
