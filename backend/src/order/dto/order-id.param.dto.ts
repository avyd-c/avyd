import { IsUUID } from 'class-validator';

/**
 * Route-param DTO for `GET /order/:id` and `GET /order/public/track/:id`. A
 * malformed id is a 400 (`validation.isUuid`); a well-formed but unknown
 * id stays a 404 from the service — never a 403, which would confirm the
 * order exists.
 */
export class OrderIdParamDto {
  @IsUUID('all')
  id: string;
}
