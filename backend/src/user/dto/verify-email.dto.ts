import { IsNotEmpty, IsEmail } from 'class-validator';
import { Transform } from 'class-transformer';
import { otpDigits } from 'src/common/utils/digits';

export class verifyEmailDto {
  @IsNotEmpty()
  @Transform(({ value }) => otpDigits(value))
  otp: string;

  @IsNotEmpty()
  @IsEmail()
  email: string;
}
