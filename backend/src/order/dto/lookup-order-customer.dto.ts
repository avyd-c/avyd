import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength, MinLength } from 'class-validator';

/**
 * Query for the POS credit-payment customer lookup.
 *
 * The term is required and at least 3 characters: an empty or very short
 * search would match almost the whole tenant's CRM through an orders-only
 * surface. It is trimmed before validation so a whitespace-only, missing or
 * too-short search is a 400, and capped at the same 80 characters as
 * `ListCustomersDto.search`.
 */
export class LookupOrderCustomerDto {
  @IsString()
  @IsNotEmpty()
  @MinLength(3)
  @MaxLength(80)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  search: string;
}
