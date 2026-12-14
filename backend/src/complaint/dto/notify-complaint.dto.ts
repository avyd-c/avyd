import { IsNotEmpty, IsUUID } from 'class-validator';

/**
 * Body of `POST /complaint/notify` (JSON, not multipart).
 *
 * Only the target id: the reply that gets sent is the one already stored on
 * the complaint, and the channel is derived from the stored `contact` in the
 * service (email when it looks like an address, sms when it normalizes to a
 * phone number). The owner never types a recipient here.
 */
export class NotifyComplaintDto {
  @IsNotEmpty()
  @IsUUID('all')
  complaintId: string;
}
