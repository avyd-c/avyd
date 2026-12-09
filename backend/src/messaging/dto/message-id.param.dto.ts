import { IsUUID } from 'class-validator';

/**
 * Route-param DTO for `GET /messages/:id` and `DELETE /messages/:id`. A
 * malformed id is a 400 (`validation.isUuid`); a well-formed but unknown
 * id stays a 404 from the service — never a 403, which would confirm the
 * message exists.
 */
export class MessageIdParamDto {
  @IsUUID('all')
  id: string;
}
