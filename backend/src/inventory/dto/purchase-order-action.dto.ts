import { IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

/** Target of an approve/cancel/delete action on one purchase order (#204). */
export class PurchaseOrderIdDto {
  @IsUUID('all')
  purchaseOrderId: string;
}

/** Cancels a purchase order that has not received any stock yet (#204). */
export class CancelPurchaseOrderDto extends PurchaseOrderIdDto {
  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;
}
