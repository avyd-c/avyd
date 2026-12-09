import { IsNotEmpty, Length, Matches } from 'class-validator';
import { Transform } from 'class-transformer';
import { normalizeIranPhone } from 'src/common/utils/phone';
import { otpDigits } from 'src/common/utils/digits';

export class ForgotPasswordDto {
  @IsNotEmpty()
  @Transform(({ value }) => normalizeIranPhone(value))
  @Matches(/^09\d{9}$/, { message: 'user.phone_invalid' })
  phonenumber: string;

  @IsNotEmpty()
  @Transform(({ value }) => otpDigits(value))
  otp: string;

  @IsNotEmpty()
  @Length(6, 50)
  password: string;
}
