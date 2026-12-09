import { IsUUID } from 'class-validator';

/**
 * Route-param DTO for `DELETE /media/:id`. A malformed id is a 400
 * (`validation.isUuid`), while a well-formed but unknown or foreign id
 * stays a 404 from the service — never a 403, which would confirm existence.
 */
export class MediaIdParamDto {
  @IsUUID('all')
  id: string;
}
