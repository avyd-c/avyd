import { IsIn, IsOptional, IsUUID } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto';
import { RESERVATION_STATUSES } from '../reservation-status';
import type { ReservationStatus } from '../reservation-status';

/** One page of the tenant's reservations, optionally narrowed. */
export class ListReservationsDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn([...RESERVATION_STATUSES], {
    message: 'table.reservation_status_invalid',
  })
  status?: ReservationStatus;

  /** Only bookings of this table. */
  @IsOptional()
  @IsUUID('all')
  tableId?: string;
}
