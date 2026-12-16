import { IsUUID } from 'class-validator';

/**
 * `:id` for the purchase-order routes. A malformed id is a 400
 * (`validation.isUuid`); a well-formed but foreign/unknown id is the
 * service's 404.
 */
export class PurchaseOrderIdParamDto {
  @IsUUID('all')
  id: string;
}
