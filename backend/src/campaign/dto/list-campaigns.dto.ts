import { IsIn, IsOptional } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto';
import {
  CAMPAIGN_CHANNELS,
  CAMPAIGN_STATUSES,
  type CampaignChannel,
  type CampaignStatus,
} from '../campaign.constants';

/** One page of the owner's campaigns, newest first, optionally filtered. */
export class ListCampaignsDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn(CAMPAIGN_STATUSES as unknown as string[])
  status?: CampaignStatus;

  @IsOptional()
  @IsIn(CAMPAIGN_CHANNELS as unknown as string[])
  channel?: CampaignChannel;
}
