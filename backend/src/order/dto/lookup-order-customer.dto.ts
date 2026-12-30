import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

/**
 * Query for the POS credit-payment customer lookup.
 *
 * The term is required: an empty search would list the whole tenant's CRM
 * through an orders-only surface. It is trimmed before validation so a
 * whitespace-only or missing search is a 400, and capped at the same 80
 * characters as `ListCustomersDto.search`.
 */
export class LookupOrderCustomerDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  search: string;
}
