import { IsNotEmpty, Matches } from 'class-validator';
import { Transform } from 'class-transformer';
import { normalizeIranPhone } from 'src/common/utils/phone';
import { otpDigits } from 'src/common/utils/digits';
import { DeviceInfoDto } from './device-info.dto';

export class verifyOtpDto extends DeviceInfoDto {
  @IsNotEmpty()
  @Transform(({ value }) => normalizeIranPhone(value))
  @Matches(/^09\d{9}$/, { message: 'user.phone_invalid' })
  phonenumber: string;

  @IsNotEmpty()
  @Transform(({ value }) => otpDigits(value))
  code: string;
}
