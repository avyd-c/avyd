import { IsUUID } from 'class-validator';

/**
 * `:id` for the waitlist routes. A malformed id is a 400
 * (`validation.isUuid`); a well-formed but foreign/unknown id is the service's
 * 404.
 */
export class WaitlistEntryIdParamDto {
  @IsUUID('all')
  id: string;
}
