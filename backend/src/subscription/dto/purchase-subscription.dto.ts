import { Type, Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { SUBSCRIPTION_DURATION_MONTHS } from '../subscription.constants';
import { PLAN_KEYS } from './plan-response';

export class PurchaseSubscriptionDto {
  @IsIn(PLAN_KEYS as unknown as string[])
  planKey: string;

  /** Term in months; 3 was withdrawn, so only 1, 6 and 12 remain. */
  @IsIn([...SUBSCRIPTION_DURATION_MONTHS], {
    message: 'subscription.duration_invalid',
  })
  @Type(() => Number)
  durationInMonths: number;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  discountCode?: string;
}
