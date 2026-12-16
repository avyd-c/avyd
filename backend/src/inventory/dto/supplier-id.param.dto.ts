import { IsUUID } from 'class-validator';

/**
 * `:id` for the supplier routes. A malformed id is a 400
 * (`validation.isUuid`); a well-formed but foreign/unknown id is the
 * service's 404.
 */
export class SupplierIdParamDto {
  @IsUUID('all')
  id: string;
}
