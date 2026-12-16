import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';

/**
 * The kitchen's only status move (#203): mark one order ready.
 *
 * `to` exists so the refusal is explicit on the wire: anything but `ready`
 * (a cancel, a payment, a jump forward) is a 400 from validation and again
 * from the service. The kitchen token has no route that could change payment
 * at all.
 */
export const KITCHEN_STATUS_TARGETS = ['ready'] as const;

export class KitchenStatusDto {
  @IsNotEmpty()
  @IsUUID('all')
  orderId: string;

  @IsNotEmpty()
  @IsIn([...KITCHEN_STATUS_TARGETS])
  to: string;

  /** Optional line for the status history row. */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
