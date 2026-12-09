import {
  IsDateString,
  IsIn,
  IsUUID,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { PaginationQueryDto } from 'src/common/dto/pagination.dto';
import {
  ORDER_PAYMENT_METHODS,
  ORDER_STATUSES,
  ORDER_TYPES,
} from '../order-status';

export class ListOrdersDto extends PaginationQueryDto {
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
  cashRegisterId?: string;

  @IsOptional()
  @IsUUID('all')
  employeeId?: string;

  @IsOptional()
  @IsIn([...ORDER_PAYMENT_METHODS])
  paymentMethod?: string;

  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;
}
