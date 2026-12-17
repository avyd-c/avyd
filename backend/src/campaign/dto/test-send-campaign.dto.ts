import {
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';

/**
 * One test message rendered from a saved campaign to a single address the
 * owner types (their own phone or email), so tuning the copy never touches the
 * customer segment.
 */
export class TestSendCampaignDto {
  @IsNotEmpty()
  @IsUUID('all')
  campaignId: string;

  /**
   * Phone or email, depending on the campaign channel. Required for
   * `sms`/`email`; a `push` test goes to the business's registered devices
   * instead and ignores it.
   */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  address?: string;
}
