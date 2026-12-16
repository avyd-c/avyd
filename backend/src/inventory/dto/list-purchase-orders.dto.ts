import { IsIn, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto';
import {
  PURCHASE_ORDER_STATUSES,
  type PurchaseOrderStatus,
} from '../inventory.constants';

/** One page of the tenant's purchase orders (#204). */
export class ListPurchaseOrdersDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn(PURCHASE_ORDER_STATUSES as unknown as string[])
  status?: PurchaseOrderStatus;

  @IsOptional()
  @IsUUID('all')
  supplierId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;
}
