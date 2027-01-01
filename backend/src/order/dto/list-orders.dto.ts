import {
  IsArray,
  IsDateString,
  IsIn,
  IsUUID,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { PaginationQueryDto } from 'src/common/dto/pagination.dto';
import {
  ORDER_PAYMENT_METHODS,
  ORDER_STATUSES,
  ORDER_TYPES,
} from '../order-status';

/**
 * Normalises the `statuses` query key into a string array.
 *
 * The first-party client comma-joins (`?statuses=pending,confirmed`) because
 * axios's default bracket format (`statuses[]=…`) keeps a literal
 * `statuses[]` key through fast-querystring and never reaches this field —
 * the same convention `GET /recommendations` uses for `history`. Repeated
 * keys (`?statuses=a&statuses=b`) and a bare single value arrive as an array
 * / string and are accepted too. Entries are trimmed, comma segments split
 * and empties dropped; absent stays absent and empty-after-normalize becomes
 * absent too, so `@IsOptional()` treats both as "no multi-status filter"
 * rather than a validation error. Non-string entries pass through untouched
 * so `@IsIn(..., { each: true })` rejects them.
 */
function toStatusArray(value: unknown): unknown {
  if (value === undefined || value === null) return value;
  const list: unknown[] = Array.isArray(value) ? value : [value];
  const normalized = list
    .flatMap((entry: unknown) =>
      typeof entry === 'string' ? entry.split(',') : [entry],
    )
    .map((entry: unknown) => (typeof entry === 'string' ? entry.trim() : entry))
    .filter((entry: unknown) => entry !== '');
  return normalized.length > 0 ? normalized : undefined;
}

export class ListOrdersDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn([...ORDER_STATUSES])
  status?: string;

  /**
   * Multi-status filter: comma-joined `?statuses=pending,confirmed` from
   * the first-party client (repeated keys also accepted). A non-empty
   * `statuses` OVERRIDES the single `status` above — never ANDs with it:
   * the POS scope presets send exactly one of the two, and pinning the
   * precedence avoids an ambiguous double filter.
   */
  @IsOptional()
  @IsArray()
  @IsIn([...ORDER_STATUSES], { each: true })
  @Transform(({ value }: { value: unknown }) => toStatusArray(value))
  statuses?: string[];

  @IsOptional()
  @IsIn([...ORDER_TYPES])
  type?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  search?: string;

  /**
   * The CRM customer whose orders to list (the customer profile's orders
   * tab). The service also matches the customer's phone, so legacy orders
   * written before the CRM link existed are included; an unknown or foreign
   * id is a 404, never another tenant's orders.
   */
  @IsOptional()
  @IsUUID('all')
  customerId?: string;

  @IsOptional()
  @IsUUID('all')
  cashRegisterId?: string;

  @IsOptional()
  @IsUUID('all')
  employeeId?: string;

  @IsOptional()
  @IsIn([...ORDER_PAYMENT_METHODS])
  paymentMethod?: string;

  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;
}
