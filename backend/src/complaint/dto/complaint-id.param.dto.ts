import { IsUUID } from 'class-validator';

/**
 * Route-param DTO for `GET /complaint/:id`. A malformed id is a 400
 * (`validation.isUuid`); a well-formed but unknown or foreign id stays a
 * 404 from the service — never a 403, which would confirm the complaint
 * exists.
 */
export class ComplaintIdParamDto {
  @IsUUID('all')
  id: string;
}
