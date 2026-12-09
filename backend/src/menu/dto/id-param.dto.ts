import { IsUUID } from 'class-validator';

/**
 * Route-param DTOs for `:id` segments. An invalid id is a 400
 * (`validation.isUuid`), not a 404 — a malformed identifier is a client
 * input error, while a well-formed but unknown id stays a 404 from the
 * service.
 */
export class MenuIdParamDto {
  @IsUUID('all')
  id: string;
}

export class CategoryIdParamDto {
  @IsUUID('all')
  id: string;
}

export class ItemIdParamDto {
  @IsUUID('all')
  id: string;
}
