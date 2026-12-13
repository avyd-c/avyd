import { Transform } from 'class-transformer';
import {
  Equals,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';

/**
 * Wire-visible tombstone written over an erased customer's name (#229).
 *
 * It is a stored value, not a translation: the row is hidden from every read
 * (soft-deleted), and an order that keeps the customer FK still renders
 * something meaningful instead of a blank name.
 */
export const ERASED_CUSTOMER_NAME = 'مشتری حذف‌شده';

/**
 * Prefix of the unique phone tombstone (`erased:<customerId>`).
 *
 * `Customer.phone` is unique per tenant, so the tombstone must stay unique.
 * The prefix is also the marker that tells an erased row from a merely
 * soft-deleted one, which is what makes a repeated erase idempotent.
 */
export const ERASED_PHONE_PREFIX = 'erased:';

/**
 * Body of `POST /customer/data/erase`.
 *
 * `confirm` must be the literal `true`: erasure is irreversible for the
 * personal fields it replaces, so a missing flag is a 400, never a silent
 * delete. `reason` is optional and lands verbatim in the audit row's details.
 */
export class EraseCustomerDataDto {
  /** The tenant-scoped customer to erase. A foreign id is a 404. */
  @IsUUID('all')
  customerId: string;

  @Equals(true, { message: 'customer.erase_confirmation_required' })
  confirm: boolean;

  /** Optional free text for the audit trail (why the erasure was requested). */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  reason?: string;
}
