import { IsIn, IsOptional } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto';
import { WAITLIST_STATUSES } from '../reservation-status';
import type { WaitlistStatus } from '../reservation-status';

/** One page of the tenant's waitlist, optionally narrowed by status. */
export class ListWaitlistEntriesDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn([...WAITLIST_STATUSES], { message: 'table.waitlist_status_invalid' })
  status?: WaitlistStatus;
}
