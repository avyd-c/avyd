import { IsBoolean, IsNotEmpty, Matches } from 'class-validator';
import { Transform } from 'class-transformer';
import { normalizeIranPhone } from '../../common/utils/phone';

/**
 * Marketing consent for one phone of this tenant (#209).
 *
 * The same canonical phone form as the CRM, so the row matched here is
 * exactly the row an order resolves to. `optedOut: true` blocks every future
 * campaign to that customer; `false` restores consent.
 */
export class CampaignConsentDto {
  @IsNotEmpty()
  @Transform(({ value }: { value: unknown }) => normalizeIranPhone(value))
  @Matches(/^09\d{9}$/, { message: 'user.phone_invalid' })
  phone: string;

  @IsBoolean()
  optedOut: boolean;
}
