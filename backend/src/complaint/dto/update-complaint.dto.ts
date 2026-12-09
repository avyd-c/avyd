import { Transform } from 'class-transformer';
import {
  IsIn,
  IsUUID,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { COMPLAINT_STATUSES } from '../complaint-status';

export class UpdateComplaintDto {
  /** Target complaint — updates carry their id, like ChangeStatusDto.orderId. */
  @IsNotEmpty()
  @IsUUID('all')
  complaintId: string;

  @IsOptional()
  @IsIn([...COMPLAINT_STATUSES])
  status?: string;

  /**
   * Owner reply. Trimmed on the way in; a blank reply counts as absent, so
   * `{ complaintId, reply: ' ' }` is `complaint.nothing_to_update`, not an
   * empty stored reply.
   */
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  reply?: string;
}
