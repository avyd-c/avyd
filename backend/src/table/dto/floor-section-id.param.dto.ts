import { IsUUID } from 'class-validator';

/**
 * `:id` for the floor-section routes. A malformed id is a 400
 * (`validation.isUuid`); a well-formed but foreign/unknown id is the service's
 * 404.
 */
export class FloorSectionIdParamDto {
  @IsUUID('all')
  id: string;
}
