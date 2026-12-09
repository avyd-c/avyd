import { IsNotEmpty, Matches } from 'class-validator';
import { Transform } from 'class-transformer';
import { normalizeIranPhone } from 'src/common/utils/phone';

export class loginOrRegisterRequestDto {
  @IsNotEmpty()
  @Transform(({ value }) => normalizeIranPhone(value))
  @Matches(/^09\d{9}$/, { message: 'user.phone_invalid' })
  phonenumber: string;
}
