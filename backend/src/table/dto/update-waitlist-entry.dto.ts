import { IsIn, IsUUID } from 'class-validator';
import { WAITLIST_STATUSES } from '../reservation-status';
import type { WaitlistStatus } from '../reservation-status';

/**
 * `POST /waitlist/update`: move one entry along the state machine.
 *
 * A repeated status is not a transition (`waiting → waiting` is rejected), so
 * an update always means the guest moved.
 */
export class UpdateWaitlistEntryDto {
  @IsUUID('all')
  id: string;

  @IsIn([...WAITLIST_STATUSES], { message: 'table.waitlist_status_invalid' })
  status: WaitlistStatus;
}
