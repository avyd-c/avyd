import { IsNotEmpty, IsUUID } from 'class-validator';

/** Dispatch one campaign now (also the retry of a failed one). */
export class SendCampaignDto {
  @IsNotEmpty()
  @IsUUID('all')
  campaignId: string;
}
