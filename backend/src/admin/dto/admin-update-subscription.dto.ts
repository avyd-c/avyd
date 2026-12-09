import { IsIn, IsInt, IsUUID, IsOptional, Min } from 'class-validator';
import { Type } from 'class-transformer';

/**
 * `POST /admin/subscription/update` — an admin changes the plan, date window
 * or status of a subscription. `DELETE /admin/subscription/:id` remains the
 * only way to remove one. The status vocabulary mirrors `UserSubscription`.
 */
export class AdminUpdateSubscriptionDto {
  @IsUUID('all')
  id: string;

  @IsOptional()
  @IsUUID('all')
  planId?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Type(() => Number)
  durationInMonths?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Type(() => Number)
  pricePaid?: number;

  @IsOptional()
  @IsIn(['pending', 'completed', 'failed'])
  status?: 'pending' | 'completed' | 'failed';

  @IsOptional()
  @Type(() => Date)
  startDate?: Date;

  @IsOptional()
  @Type(() => Date)
  endDate?: Date;
}
