import {
  IsString,
  IsOptional,
  IsEmail,
  Matches,
  IsIn,
  IsArray,
  IsObject,
  IsDate,
  IsNumber,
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
  @Type(() => Number)
  seatingCapacity?: number;

  @IsOptional()
  @IsObject()
  workingHours?: Record<string, string>;

  @IsOptional()
  @IsArray()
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
  @IsIn(ORDERING_METHODS as unknown as string[], { each: true })
  ordering_methods?: OrderingMethod[];

  @IsOptional()
  @IsArray()
  @IsIn(PAYMENT_METHODS as unknown as string[], { each: true })
  payment_methods?: PaymentMethod[];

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
