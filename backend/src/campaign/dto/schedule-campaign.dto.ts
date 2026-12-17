import { IsISO8601, IsNotEmpty, IsOptional, IsUUID } from 'class-validator';

/**
 * Schedules a campaign, or cancels its schedule when `scheduledAt` is absent
 * or null (the campaign returns to draft and is never sent by the timer).
 */
export class ScheduleCampaignDto {
  @IsNotEmpty()
  @IsUUID('all')
  campaignId: string;

  @IsOptional()
  @IsISO8601()
  scheduledAt?: string | null;
}
