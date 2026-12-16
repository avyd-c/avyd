import {
  IsString,
  IsOptional,
  IsEmail,
  Matches,
  IsIn,
  IsArray,
  ArrayMaxSize,
  IsObject,
  IsDate,
  IsNumber,
  IsInt,
  IsBoolean,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { normalizeIranPhone } from 'src/common/utils/phone';
import {
  BUSINESS_TYPES,
  ORDERING_METHODS,
  PAYMENT_METHODS,
  WORKING_DAYS,
  BusinessType,
  OrderingMethod,
  PaymentMethod,
  WorkingDay,
} from '../user.constants';

/**
 * A blank control means "not provided".
 *
 * `@IsOptional()` skips validation only for `null`/`undefined`, so an empty
 * string still reached `@IsEmail`/`@Matches`/`@IsIn` and turned every
 * save of a half-completed form into a 400. Forms submit every control they
 * render, so an untouched text box or select sends `""` rather than omitting the
 * key — normalising it here means "left blank" never reaches a validator and
 * never reaches PostgreSQL either (`UserService` only writes defined values).
 *
 * Only strings are affected: `0`, `false` and `[]` are values, not blanks, and
 * pass through untouched.
 */
export function blankStringToAbsent(params: { value: unknown }): unknown {
  return typeof params.value === 'string' && params.value.trim() === ''
    ? undefined
    : params.value;
}

/**
 * One day's opening range: `HH:MM-HH:MM`, 24-hour, zero padded.
 *
 * `open` later than `close` is a range that crosses midnight (`18:00-02:00`),
 * which a late-night business legitimately has, so the DTO pins the format
 * only and leaves the meaning to the clients that render it.
 */
export const WORKING_HOURS_RANGE =
  /^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Per-day opening range, keyed by `WorkingDay`.
 *
 * A day that is absent (or sent blank) is closed. Declaring the seven days as
 * properties rather than accepting a free record is what lets the global
 * `whitelist + forbidNonWhitelisted` pipe reject `workingHours[xyz]` and
 * `workingHours[mon] = '9-18'` instead of storing them as dead JSON.
 */
export class WorkingHoursDto {
  @IsOptional()
  @Matches(WORKING_HOURS_RANGE, { message: 'user.working_hours_invalid' })
  @Transform(blankStringToAbsent)
  sat?: string;

  @IsOptional()
  @Matches(WORKING_HOURS_RANGE, { message: 'user.working_hours_invalid' })
  @Transform(blankStringToAbsent)
  sun?: string;

  @IsOptional()
  @Matches(WORKING_HOURS_RANGE, { message: 'user.working_hours_invalid' })
  @Transform(blankStringToAbsent)
  mon?: string;

  @IsOptional()
  @Matches(WORKING_HOURS_RANGE, { message: 'user.working_hours_invalid' })
  @Transform(blankStringToAbsent)
  tue?: string;

  @IsOptional()
  @Matches(WORKING_HOURS_RANGE, { message: 'user.working_hours_invalid' })
  @Transform(blankStringToAbsent)
  wed?: string;

  @IsOptional()
  @Matches(WORKING_HOURS_RANGE, { message: 'user.working_hours_invalid' })
  @Transform(blankStringToAbsent)
  thu?: string;

  @IsOptional()
  @Matches(WORKING_HOURS_RANGE, { message: 'user.working_hours_invalid' })
  @Transform(blankStringToAbsent)
  fri?: string;
}

export class UpdateUserInfoDto {
  @IsOptional()
  @IsString()
  @Transform(blankStringToAbsent)
  name?: string;

  @IsOptional()
  @IsEmail()
  @Transform(blankStringToAbsent)
  email?: string;

  @IsOptional()
  @Transform(({ value }) => normalizeIranPhone(value))
  @Matches(/^09\d{9}$/, { message: 'user.phone_invalid' })
  phonenumber?: string;

  @IsOptional()
  @IsString()
  @Transform(blankStringToAbsent)
  province?: string;

  @IsOptional()
  @IsString()
  @Transform(blankStringToAbsent)
  city?: string;

  @IsOptional()
  @IsString()
  @Transform(blankStringToAbsent)
  logo?: string;

  @IsOptional()
  @IsIn(BUSINESS_TYPES as unknown as string[])
  @Transform(blankStringToAbsent)
  businessType?: BusinessType;

  @IsOptional()
  @IsNumber()
  @Min(0, { message: 'user.seating_capacity_invalid' })
  @Type(() => Number)
  seatingCapacity?: number;

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => WorkingHoursDto)
  workingHours?: WorkingHoursDto;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(WORKING_DAYS.length)
  @IsIn(WORKING_DAYS as unknown as string[], { each: true })
  workingDays?: WorkingDay[];

  @IsOptional()
  @IsString()
  @Transform(blankStringToAbsent)
  fullAddress?: string;

  @IsOptional()
  @IsArray()
  location?: [number, number];

  @IsOptional()
  @IsString()
  @Transform(blankStringToAbsent)
  instagramHandle?: string;

  @IsOptional()
  @IsString()
  @Transform(blankStringToAbsent)
  telegramHandle?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  menuLanguages?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(ORDERING_METHODS.length)
  @IsIn(ORDERING_METHODS as unknown as string[], { each: true })
  ordering_methods?: OrderingMethod[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(PAYMENT_METHODS.length)
  @IsIn(PAYMENT_METHODS as unknown as string[], { each: true })
  payment_methods?: PaymentMethod[];

  /**
   * Minutes a pending order may wait before the expiry sweep cancels it
   * (#215). Zero is a value, not a blank: it disables automatic expiry for
   * this tenant. One week is the cap.
   */
  @IsOptional()
  @IsInt({ message: 'user.pending_order_ttl_invalid' })
  @Min(0, { message: 'user.pending_order_ttl_invalid' })
  @Max(10080, { message: 'user.pending_order_ttl_invalid' })
  @Type(() => Number)
  pendingOrderTtlMinutes?: number;

  /**
   * Service-charge rate in basis points (#309): 10000 = 100%, so 1000 = 10%.
   * Integer only; the order flow computes
   * `serviceCharge = round((subtotal - discount) * rate / 10000)`.
   * 0 (the default) disables the service charge.
   */
  @IsOptional()
  @IsInt({ message: 'user.service_charge_rate_invalid' })
  @Min(0, { message: 'user.service_charge_rate_invalid' })
  @Max(10000, { message: 'user.service_charge_rate_invalid' })
  @Type(() => Number)
  serviceChargeRate?: number;

  /**
   * Tax rate in basis points (#309): 10000 = 100%, so 1000 = 10%.
   * Computed on the same discounted base as the service charge.
   * 0 (the default) disables tax.
   */
  @IsOptional()
  @IsInt({ message: 'user.tax_rate_invalid' })
  @Min(0, { message: 'user.tax_rate_invalid' })
  @Max(10000, { message: 'user.tax_rate_invalid' })
  @Type(() => Number)
  taxRate?: number;

  /**
   * Loyalty programme on/off (#322). Off stops future earning and redemption
   * (#323); points already earned stay readable and are redeemable again once
   * it is switched back on. Multipart sends the string `'true'`/`'false'`, so
   * this is the same transform `isActive` uses.
   */
  @IsOptional()
  @IsBoolean()
  @Transform(
    ({ value }: { value: unknown }) => value === true || value === 'true',
  )
  loyaltyEnabled?: boolean;

  /**
   * Earn rate in basis points (#322): 10000 = 100%, so 100 = 1%.
   * Integer only; a completed order credits
   * `floor((subtotal - discount) * rate / 10000)` points.
   * 0 (the default) earns nothing.
   */
  @IsOptional()
  @IsInt({ message: 'user.loyalty_earn_rate_invalid' })
  @Min(0, { message: 'user.loyalty_earn_rate_invalid' })
  @Max(10000, { message: 'user.loyalty_earn_rate_invalid' })
  @Type(() => Number)
  loyaltyEarnRate?: number;

  /**
   * The app money unit (Toman) one point is worth when redeemed (#322),
   * integer.
   *
   * Money per point, not a percent of the order: the outstanding balance is a
   * liability (`balance * value`) the owner report can price, and one point is
   * worth the same on every order. 0 makes points unredeemable; the default 1
   * makes a 1% earn redeem for exactly what it earned.
   */
  @IsOptional()
  @IsInt({ message: 'user.loyalty_redemption_value_invalid' })
  @Min(0, { message: 'user.loyalty_redemption_value_invalid' })
  @Max(1000000, { message: 'user.loyalty_redemption_value_invalid' })
  @Type(() => Number)
  loyaltyRedemptionValue?: number;

  /**
   * Days an earned point stays valid (#322). 0 (the default) means it never
   * expires. The cap matches the data-retention window (10 years).
   */
  @IsOptional()
  @IsInt({ message: 'user.loyalty_expiry_days_invalid' })
  @Min(0, { message: 'user.loyalty_expiry_days_invalid' })
  @Max(3650, { message: 'user.loyalty_expiry_days_invalid' })
  @Type(() => Number)
  loyaltyExpiryDays?: number;

  @IsOptional()
  @IsString()
  @Transform(blankStringToAbsent)
  businessName?: string;

  /**
   * Registration year of the business. Deliberately left without
   * `blankStringToAbsent`: `@Type(() => Date)` runs *before* `@Transform`, so by
   * the time a transform sees this field an empty string is already an Invalid
   * Date. Mapping that to `undefined` would also swallow a genuinely
   * unparseable date and report it as saved — the same dishonesty this DTO is
   * being fixed for. It needs a deliberate decision, not a side effect.
   */
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  established_date?: Date;

  @IsOptional()
  @IsString()
  @Transform(blankStringToAbsent)
  business_license_number?: string;

  @IsOptional()
  @IsString()
  @Transform(blankStringToAbsent)
  tax_id?: string;
}
