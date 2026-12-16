import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsUUID,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { MENU_LANGUAGES } from '../../menu/menu-languages';
import { ORDER_TYPES } from '../order-status';

function trim(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

export class OrderLineSelectionDto {
  /**
   * Must exactly match one option-group name on the item. The server
   * resolves the price from the stored group — the client never sends money.
   */
  @IsNotEmpty()
  @IsString()
  @MaxLength(80)
  @Transform(({ value }: { value: unknown }) => trim(value))
  groupName: string;

  /** Must exactly match one option name inside the named group. */
  @IsNotEmpty()
  @IsString()
  @MaxLength(80)
  @Transform(({ value }: { value: unknown }) => trim(value))
  optionName: string;
}

export class PublicOrderLineDto {
  @IsNotEmpty()
  @IsUUID('all')
  menuItemId: string;

  @IsInt()
  @Min(1)
  @Max(1000)
  @Type(() => Number)
  qty: number;

  /**
   * Single-select picks, at most one per group. Absent (or []) = no
   * customisation. Required groups must each have exactly one pick, unknown
   * group/option names and duplicate-group picks are rejected at creation.
   */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => OrderLineSelectionDto)
  selections?: OrderLineSelectionDto[];
}

export class CreatePublicOrderDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => PublicOrderLineDto)
  items: PublicOrderLineDto[];

  @IsIn([...ORDER_TYPES])
  type: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  table?: string;

  @IsNotEmpty()
  @IsString()
  @MaxLength(80)
  customerName: string;

  @IsOptional()
  @IsString()
  @Matches(/^09\d{9}$/, { message: 'user.phone_invalid' })
  customerPhone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;

  /**
   * Optional promo code (#197), shared by the public storefront
   * (`POST /order/public/:slug`) and the manual order (`POST /order/create`).
   * The client sends only the code string, never money: the server resolves
   * the type/value from `DiscountCode` and computes `discount`/`total`.
   * Normalised to trimmed upper-case here; a code that cannot be applied is
   * rejected with an `order.discount_*` key, never silently ignored.
   */
  @IsOptional()
  @IsString()
  @MaxLength(40, { message: 'order.discount_invalid' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  discountCode?: string;

  /**
   * Optional tip in integer Rial (#309). This is the ONLY client-supplied
   * money field on an order: `serviceCharge` and `tax` are computed by the
   * server from the tenant's configured rates, and the strict whitelist
   * rejects either of them with a 400. Absent (or 0) keeps the pre-#309
   * behaviour. Bounded so a tip alone can never overflow the Int4 money
   * columns; the combined receipt total is still checked by
   * `order.total_too_large`.
   */
  @IsOptional()
  @IsInt({ message: 'order.tip_invalid' })
  @Min(0, { message: 'order.tip_invalid' })
  @Max(1000000000, { message: 'order.tip_invalid' })
  @Type(() => Number)
  tip?: number;

  /**
   * Optional loyalty points to spend as an order discount (#323), shared by
   * the public storefront (`POST /order/public/:slug`) and the manual/POS
   * order (`POST /order/create`).
   *
   * The client sends POINTS, never money: one point is worth the tenant's
   * `loyaltyRedemptionValue`, and the server prices the discount and debits
   * the customer's ledger atomically with the order. Requires a customer link
   * (`customerId` or `customerPhone`), a plan with the loyalty feature and an
   * enabled programme; asking for more points than the balance, or a value
   * above the order's net (`subtotal - discountCode amount`), is a 400, never
   * a silent clamp. `null` is treated exactly like absent (no redeem) so a
   * JSON `null` can never be read as "redeem zero". Absent keeps the
   * pre-#323 wire byte for byte.
   */
  @IsOptional()
  @IsInt({ message: 'order.redeem_points_invalid' })
  @Min(1, { message: 'order.redeem_points_invalid' })
  @Max(2147483647, { message: 'order.redeem_points_invalid' })
  @Type(() => Number)
  pointsToRedeem?: number;

  @IsOptional()
  @IsString()
  lang?: string;

  // Pinned: the 'pos' source exists for cashier orders (#143) but must never
  // arrive from the public storefront — it is set server-side only.
  @IsOptional()
  @IsIn(['qr', 'owner'])
  source?: string;
}

export function normalizeOrderLang(
  lang: unknown,
  enabled: string[],
  fallback: string,
): string {
  const lower = typeof lang === 'string' ? lang.trim().toLowerCase() : '';
  if (lower && enabled.includes(lower)) return lower;
  if (
    lower &&
    (MENU_LANGUAGES as readonly string[]).includes(lower) &&
    !enabled.includes(lower)
  ) {
    return fallback;
  }
  return enabled.includes(lower) ? lower : fallback;
}
