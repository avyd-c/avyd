import {
  IsDateString,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';

/**
 * Header edit of one draft purchase order (#204). Lines are fixed at
 * creation; a wrong draft is deleted and re-created. Omitted fields stay
 * untouched.
 */
export class UpdatePurchaseOrderDto {
  @IsUUID('all')
  purchaseOrderId: string;

  @IsOptional()
  @IsUUID('all')
  supplierId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;

  @IsOptional()
  @IsDateString()
  expectedAt?: string;
}
