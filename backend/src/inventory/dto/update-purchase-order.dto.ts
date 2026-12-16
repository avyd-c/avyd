import {
  IsDateString,
  IsString,
  IsUUID,
  MaxLength,
  ValidateIf,
} from 'class-validator';

/**
 * Header edit of one draft purchase order (#204). Lines are fixed at
 * creation; a wrong draft is deleted and re-created. Omitted fields stay
 * untouched.
 *
 * Optional fields use `ValidateIf` (never `IsOptional`) so an explicit `null`
 * still fails its type check instead of reaching a non-nullable column as a
 * generic 500.
 */
export class UpdatePurchaseOrderDto {
  @IsUUID('all')
  purchaseOrderId: string;

  @ValidateIf((dto: UpdatePurchaseOrderDto) => dto.supplierId !== undefined)
  @IsUUID('all')
  supplierId?: string;

  @ValidateIf((dto: UpdatePurchaseOrderDto) => dto.notes !== undefined)
  @IsString()
  @MaxLength(500)
  notes?: string;

  @ValidateIf((dto: UpdatePurchaseOrderDto) => dto.expectedAt !== undefined)
  @IsDateString()
  expectedAt?: string;
}
