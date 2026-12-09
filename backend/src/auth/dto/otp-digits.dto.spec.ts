import 'reflect-metadata';
import { AppValidationPipe } from 'src/common/pipes/app-validation.pipe';
import { AppValidationException } from 'src/common/response/app-validation.exception';
import { verifyOtpDto } from './verify-otp.dto';
import { ForgotPasswordDto } from './forgot-password.dto';
import { verifyPhonenumberDto } from 'src/user/dto/verify-phonenumber.dto';
import { verifyEmailDto } from 'src/user/dto/verify-email.dto';

/**
 * The OTP is generated and compared as an ASCII string, so a code typed on a
 * Persian keyboard (`۱۲۳۴۵۶`, `١٢٣٤٥٦`) has to reach `OtpService.verifyOtp`
 * already folded. Runs the real global pipe, like `auth-phone.dto.spec.ts`.
 */

type OtpDto = { code?: string; otp?: string };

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
  dto: new () => object,
  body: Record<string, unknown>,
): Promise<OtpDto> {
  return (await setup().transform(body, {
    type: 'body',
    metatype: dto,
  })) as OtpDto;
}

const CASES: Array<{
  name: string;
  dto: new () => object;
  body: Record<string, unknown>;
  expected: string;
  field: 'code' | 'otp';
  read: (instance: OtpDto) => string | undefined;
}> = [
  // login-with-otp
  {
    name: 'verifyOtpDto',
    dto: verifyOtpDto,
    body: { phonenumber: '09123456789', code: '۱۲۳۴۵۶' },
    expected: '123456',
    field: 'code',
    read: (i) => i.code,
  },
  // forgot-password
  {
    name: 'ForgotPasswordDto',
    dto: ForgotPasswordDto,
    body: {
      phonenumber: '+989123456789',
      otp: '٠١٢٣٤٥',
      password: 'strongpass',
    },
    expected: '012345',
    field: 'otp',
    read: (i) => i.otp,
  },
  // change phone
  {
    name: 'verifyPhonenumberDto',
    dto: verifyPhonenumberDto,
    body: { phonenumber: '09123456789', otp: '۹۸۷۶۵۴' },
    expected: '987654',
    field: 'otp',
    read: (i) => i.otp,
  },
  // verify email
  {
    name: 'verifyEmailDto',
    dto: verifyEmailDto,
    body: { email: 'owner@example.com', otp: '۱۲۳۴۵۶' },
    expected: '123456',
    field: 'otp',
    read: (i) => i.otp,
  },
];

describe('OTP DTOs accept Persian and Arabic-Indic digits', () => {
  it.each(CASES)(
    'folds the code for $name',
    async ({ dto, body, read, expected }) => {
      const instance = await bind(dto, body);

      expect(read(instance)).toBe(expected);
    },
  );

  it.each(CASES)(
    'leaves an ASCII code untouched for $name',
    async ({ dto, body, read, expected }) => {
      const ascii = { ...body };
      if ('code' in ascii) ascii.code = expected;
      if ('otp' in ascii) ascii.otp = expected;

      const instance = await bind(dto, ascii);

      expect(read(instance)).toBe(expected);
    },
  );
});

it('strips separators and bidi marks before the service', async () => {
  const instance = await bind(verifyOtpDto, {
    phonenumber: '09123456789',
    code: '۱۲۳ ۴۵۶\u200f',
  });

  expect(instance.code).toBe('123456');
});

describe('the OTP field is still required', () => {
  it.each(CASES)(
    'rejects a missing code for $name',
    async ({ dto, body, field }) => {
      const without = { ...body };
      delete without[field];

      const failure = setup().transform(without, {
        type: 'body',
        metatype: dto,
      });

      await expect(failure).rejects.toBeInstanceOf(AppValidationException);
      const error = (await failure.catch(
        (e: unknown) => e,
      )) as AppValidationException;
      expect(error.fieldErrors.map((entry) => entry.field)).toContain(field);
    },
  );
});
