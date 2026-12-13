import { IsNotEmpty, Matches } from 'class-validator';
import { Transform } from 'class-transformer';
import { normalizeIranPhone } from 'src/common/utils/phone';
import { DeviceInfoDto } from './device-info.dto';

export class loginDto extends DeviceInfoDto {
  @IsNotEmpty()
  @Transform(({ value }) => normalizeIranPhone(value))
  @Matches(/^09\d{9}$/, { message: 'user.phone_invalid' })
  phonenumber: string;

  @IsNotEmpty()
  password: string;
}
