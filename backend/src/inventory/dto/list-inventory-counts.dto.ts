import { IsIn, IsOptional } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto';
import {
  INVENTORY_COUNT_STATUSES,
  type InventoryCountStatus,
} from '../inventory.constants';

/** One page of the tenant's stock counts (#204). */
export class ListInventoryCountsDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn(INVENTORY_COUNT_STATUSES as unknown as string[])
  status?: InventoryCountStatus;
}
