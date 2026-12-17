import { IsIn, IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';
import { Type } from 'class-transformer';
import {
  CAMPAIGN_CHANNELS,
  CAMPAIGN_SEGMENTS,
  INACTIVE_DAYS_MAX,
  type CampaignChannel,
  type CampaignSegment,
} from '../campaign.constants';

/**
 * What a preview resolves. Either a saved campaign (`campaignId`) or an
 * inline segment definition (`segment` + optional `inactiveDays`) for the
 * builder before the draft exists. The service rejects neither-source with
 * `campaign.segment_required`.
 */
export class PreviewCampaignDto {
  @IsOptional()
  @IsUUID('all')
  campaignId?: string;

  @IsOptional()
  @IsIn(CAMPAIGN_SEGMENTS as unknown as string[])
  segment?: CampaignSegment;

  /** Only for an inline preview; a saved campaign keeps its own channel. */
  @IsOptional()
  @IsIn(CAMPAIGN_CHANNELS as unknown as string[])
  channel?: CampaignChannel;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(INACTIVE_DAYS_MAX)
  @Type(() => Number)
  inactiveDays?: number;
}
