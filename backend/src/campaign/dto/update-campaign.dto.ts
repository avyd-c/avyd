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

/** A draft's editable fields. Absent fields stay untouched. */
export class UpdateCampaignDto {
  @IsNotEmpty()
  @IsUUID('all')
  id: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  @Transform(({ value }: { value: unknown }) => trim(value))
  name?: string;

  @IsOptional()
  @IsIn(CAMPAIGN_CHANNELS as unknown as string[])
  channel?: CampaignChannel;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  @Transform(({ value }: { value: unknown }) => trim(value))
  body?: string;

  @IsOptional()
  @IsIn(CAMPAIGN_SEGMENTS as unknown as string[])
  segment?: CampaignSegment;

  /**
   * The `inactive` window. An explicit `null` clears it for every other
   * segment; the `inactive` segment still requires a window (the service
   * answers `campaign.inactive_days_required`), exactly like create.
   * `undefined` leaves it untouched.
   */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(INACTIVE_DAYS_MAX)
  @Type(() => Number)
  inactiveDays?: number | null;
}
