import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';
import {
  CAMPAIGN_CHANNELS,
  CAMPAIGN_SEGMENTS,
  INACTIVE_DAYS_MAX,
  type CampaignChannel,
  type CampaignSegment,
} from '../campaign.constants';

/** A draft's editable fields. Absent fields stay untouched. */
export class UpdateCampaignDto {
  @IsNotEmpty()
  @IsUUID('all')
  id: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsIn(CAMPAIGN_CHANNELS as unknown as string[])
  channel?: CampaignChannel;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  body?: string;

  @IsOptional()
  @IsIn(CAMPAIGN_SEGMENTS as unknown as string[])
  segment?: CampaignSegment;

  /**
   * The `inactive` window. An explicit `null` clears it (back to the
   * default); `undefined` leaves it untouched.
   */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(INACTIVE_DAYS_MAX)
  @Type(() => Number)
  inactiveDays?: number | null;
}
