import 'reflect-metadata';
import { AppValidationPipe } from 'src/common/pipes/app-validation.pipe';
import { AppValidationException } from 'src/common/response/app-validation.exception';
import { loginDto } from './login.dto';
import { loginOrRegisterRequestDto } from './login-or-register-request.dto';
import { verifyOtpDto } from './verify-otp.dto';
import { ForgotPasswordDto } from './forgot-password.dto';
import { CreateUserDto } from 'src/user/dto/create-user.dto';
import { verifyPhonenumberDto } from 'src/user/dto/verify-phonenumber.dto';
import { UpdateUserInfoDto } from 'src/user/dto/update-user-info.dto';

/**
 * Step 1 of every login (check-phone), the OTP pair and password login share
 * one canonical phone: the number people type with `+98`, `0098` or Persian
 * digits has to reach the service as `09…`, because the OTP key and the user
 * lookup are keyed by it. Runs the real global pipe, so this is the HTTP gate
 * (`transform: true` → `@Transform` runs before `@Matches`).
 */

type PhoneDto = { phonenumber?: string };

function setup() {
  // Identity translation: assertions stay on keys, never on sentences.
  return new AppValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    translate: (key: string) => key,
  });
}

async function bind(
  pipe: AppValidationPipe,
  dto: new () => object,
  body: Record<string, unknown>,
): Promise<PhoneDto> {
  return (await pipe.transform(body, {
    type: 'body',
    metatype: dto,
  })) as PhoneDto;
}

const CASES: Array<{
  name: string;
  dto: new () => object;
  body: Record<string, unknown>;
}> = [
  // check-phone
  {
    name: 'CreateUserDto',
    dto: CreateUserDto,
    body: { phonenumber: '۰۹۱۲۳۴۵۶۷۸۹' },
  },
  // send-otp
  {
    name: 'loginOrRegisterRequestDto',
    dto: loginOrRegisterRequestDto,
    body: { phonenumber: '+98 912 345 6789' },
  },
  // login-with-otp
  {
    name: 'verifyOtpDto',
    dto: verifyOtpDto,
    body: { phonenumber: '00989123456789', code: '123456' },
  },
  // login-with-password
  {
    name: 'loginDto',
    dto: loginDto,
    body: { phonenumber: '+989123456789', password: 'secret' },
  },
  // forgot-password
  {
    name: 'ForgotPasswordDto',
    dto: ForgotPasswordDto,
    body: {
      phonenumber: '989123456789',
      otp: '123456',
      password: 'strongpass',
    },
  },
  // change-phone
  {
    name: 'verifyPhonenumberDto',
    dto: verifyPhonenumberDto,
    body: { phonenumber: '+98 912 345 6789', otp: '123456' },
  },
  // profile update
  {
    name: 'UpdateUserInfoDto',
    dto: UpdateUserInfoDto,
    body: { phonenumber: '+989123456789' },
  },
];

describe('phone DTOs accept an international mobile number', () => {
  it.each(CASES)('canonicalizes the input for $name', async ({ dto, body }) => {
    const instance = await bind(setup(), dto, body);

    expect(instance.phonenumber).toBe('09123456789');
  });

  it.each(CASES)(
    'still rejects an incomplete number for $name',
    async ({ dto, body }) => {
      const failure = setup().transform(
        { ...body, phonenumber: '+98912' },
        { type: 'body', metatype: dto },
      );

      await expect(failure).rejects.toBeInstanceOf(AppValidationException);
      const error = (await failure.catch(
        (e: unknown) => e,
      )) as AppValidationException;
      expect(error.fieldErrors).toEqual([
        {
          field: 'phonenumber',
          code: 'user.phone_invalid',
          message: 'user.phone_invalid',
        },
      ]);
    },
  );
});
