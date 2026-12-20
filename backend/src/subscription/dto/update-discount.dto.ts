import { Type, Transform } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsISO8601,
  IsNumber,
  IsOptional,
  IsString,
  IsNotEmpty,
  IsInt,
  MaxLength,
  Min,
  Validate,
} from 'class-validator';
import { PLAN_KEYS } from './plan-response';
import { DISCOUNT_TYPES } from './discount-response';
import { DiscountValueConstraint } from './discount-value.validator';

export class UpdateDiscountDto {
  @IsString()
  @IsNotEmpty()
  id: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  code?: string;

  @IsOptional()
  @IsIn(DISCOUNT_TYPES as unknown as string[])
  type?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Validate(DiscountValueConstraint)
  value?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  maxUses?: number;

  @IsOptional()
  @IsISO8601()
  expiresAt?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @IsIn(PLAN_KEYS as unknown as string[], { each: true })
  applicablePlans?: string[];

  /** #197: scopes the code to orders instead of subscriptions. */
  @IsOptional()
  @IsBoolean()
  applicableToOrders?: boolean;

  @IsOptional()
  @IsBoolean()
  @Transform(
    ({ value }: { value: unknown }) => value === true || value === 'true',
  )
  isActive?: boolean;
}
