import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Type, Transform } from 'class-transformer';
import {
  CAMPAIGN_CHANNELS,
  CAMPAIGN_SEGMENTS,
  INACTIVE_DAYS_MAX,
  type CampaignChannel,
  type CampaignSegment,
} from '../campaign.constants';

function trim(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

/**
 * A new campaign. It is created as a draft: nothing is sent until the owner
 * previews and sends (or schedules) it.
 */
export class CreateCampaignDto {
  @IsNotEmpty()
  @IsString()
  @MaxLength(120)
  @Transform(({ value }: { value: unknown }) => trim(value))
  name: string;

  /** Defaults to `sms` (the market's primary channel) in the service. */
  @IsOptional()
  @IsIn(CAMPAIGN_CHANNELS as unknown as string[])
  channel?: CampaignChannel;

  /** The message body every channel renders through its strategy. */
  @IsNotEmpty()
  @IsString()
  @MaxLength(2000)
  @Transform(({ value }: { value: unknown }) => trim(value))
  body: string;

  @IsIn(CAMPAIGN_SEGMENTS as unknown as string[])
  segment: CampaignSegment;

  /** The `inactive` window; required for that segment, ignored otherwise. */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(INACTIVE_DAYS_MAX)
  @Type(() => Number)
  inactiveDays?: number;
}
