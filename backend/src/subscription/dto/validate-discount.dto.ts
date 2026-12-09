import { Type, Transform } from 'class-transformer';
import { IsIn, IsString, IsNotEmpty, MaxLength } from 'class-validator';
import { SUBSCRIPTION_DURATION_MONTHS } from '../subscription.constants';
import { PLAN_KEYS } from './plan-response';

export class ValidateDiscountDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  code: string;

  @IsIn(PLAN_KEYS as unknown as string[])
  planKey: string;

  @IsIn([...SUBSCRIPTION_DURATION_MONTHS], {
    message: 'subscription.duration_invalid',
  })
  @Type(() => Number)
  durationInMonths: number;
}
