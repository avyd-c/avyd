import { Transform, Type } from 'class-transformer';
import {
  IsDateString,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { MAX_TABLE_CAPACITY } from './create-table.dto';
import { IsAfterStart } from './create-reservation.dto';
import { RESERVATION_STATUSES } from '../reservation-status';
import type { ReservationStatus } from '../reservation-status';

function trim(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

/**
 * `POST /reservation/update`: the target id plus the fields to change.
 *
 * Optional fields use `ValidateIf` (never `IsOptional`) so an explicit `null`
 * still fails its type check instead of reaching a non-nullable column.
 */
export class UpdateReservationDto {
  @IsUUID('all')
  id: string;

  /** Moves the booking to another table of the same tenant. */
  @ValidateIf((dto: UpdateReservationDto) => dto.tableId !== undefined)
  @IsUUID('all')
  tableId?: string;

  @ValidateIf((dto: UpdateReservationDto) => dto.customerName !== undefined)
  @IsNotEmpty({ message: 'table.customer_name_required' })
  @IsString()
  @MaxLength(80)
  @Transform(({ value }: { value: unknown }) => trim(value))
  customerName?: string;

  @ValidateIf((dto: UpdateReservationDto) => dto.customerPhone !== undefined)
  @IsString()
  @MaxLength(20)
  @Transform(({ value }: { value: unknown }) => trim(value))
  customerPhone?: string;

  @ValidateIf((dto: UpdateReservationDto) => dto.startsAt !== undefined)
  @IsDateString({}, { message: 'table.reservation_time_invalid' })
  startsAt?: string;

  @ValidateIf((dto: UpdateReservationDto) => dto.endsAt !== undefined)
  @IsDateString({}, { message: 'table.reservation_time_invalid' })
  @IsAfterStart({ message: 'table.reservation_time_invalid' })
  endsAt?: string;

  @ValidateIf((dto: UpdateReservationDto) => dto.partySize !== undefined)
  @IsInt({ message: 'table.reservation_party_size_invalid' })
  @Min(1, { message: 'table.reservation_party_size_invalid' })
  @Max(MAX_TABLE_CAPACITY, { message: 'table.reservation_party_size_invalid' })
  @Type(() => Number)
  partySize?: number;

  @ValidateIf((dto: UpdateReservationDto) => dto.notes !== undefined)
  @IsString()
  @MaxLength(500)
  @Transform(({ value }: { value: unknown }) => trim(value))
  notes?: string;

  /** Only the edges of the state machine are accepted; the service enforces them. */
  @ValidateIf((dto: UpdateReservationDto) => dto.status !== undefined)
  @IsIn([...RESERVATION_STATUSES], {
    message: 'table.reservation_status_invalid',
  })
  status?: ReservationStatus;
}
