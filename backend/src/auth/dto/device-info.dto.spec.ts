import 'reflect-metadata';
import { AppValidationPipe } from 'src/common/pipes/app-validation.pipe';
import { AppValidationException } from 'src/common/response/app-validation.exception';
import { DEVICE_ID_PATTERN, DEVICE_NAME_MAX_LENGTH } from './device-info.dto';
import { loginDto } from './login.dto';
import { employeeLoginDto } from './employee-login.dto';
import { verifyOtpDto } from './verify-otp.dto';

/**
 * The device identity is declared once on `DeviceInfoDto` and inherited by
 * every route that can open a session. Runs the real global pipe
 * (`whitelist + forbidNonWhitelisted + transform`), so this is the HTTP gate:
 * an undeclared device field must be a 400, and a bad value must reach the
 * client as its i18n key, not an English sentence.
 */

type DeviceFields = { deviceId?: string; deviceName?: string };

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
): Promise<DeviceFields> {
  return (await setup().transform(body, {
    type: 'body',
    metatype: dto,
  })) as DeviceFields;
}

async function failureOf(
  dto: new () => object,
  body: Record<string, unknown>,
): Promise<AppValidationException> {
  const failure = setup().transform(body, { type: 'body', metatype: dto });
  await expect(failure).rejects.toBeInstanceOf(AppValidationException);
  const error: unknown = await failure.catch((e: unknown) => e);
  return error as AppValidationException;
}

const CASES: Array<{
  name: string;
  dto: new () => object;
  body: Record<string, unknown>;
}> = [
  // login-with-password
  {
    name: 'loginDto',
    dto: loginDto,
    body: { phonenumber: '09123456789', password: 'secret' },
  },
  // employee-login
  {
    name: 'employeeLoginDto',
    dto: employeeLoginDto,
    body: { username: 'sara', password: 'secret' },
  },
  // login-with-otp
  {
    name: 'verifyOtpDto',
    dto: verifyOtpDto,
    body: { phonenumber: '09123456789', code: '123456' },
  },
];

describe('device info DTOs', () => {
  it.each(CASES)(
    'accept a valid device identity for $name',
    async ({ dto, body }) => {
      const instance = await bind(dto, {
        ...body,
        deviceId: 'install-abc.123:xyz_4',
        deviceName: 'Chrome on macOS',
      });

      expect(instance.deviceId).toBe('install-abc.123:xyz_4');
      expect(instance.deviceName).toBe('Chrome on macOS');
    },
  );

  it.each(CASES)(
    'keep both fields optional for $name',
    async ({ dto, body }) => {
      const instance = await bind(dto, body);

      // A client that sends neither keeps working: implicit device.
      expect(instance.deviceId).toBeUndefined();
      expect(instance.deviceName).toBeUndefined();
    },
  );

  it.each(CASES)(
    'reject a malformed device id for $name',
    async ({ dto, body }) => {
      const error = await failureOf(dto, { ...body, deviceId: 'short' });

      expect(error.fieldErrors).toEqual([
        {
          field: 'deviceId',
          code: 'auth.device_id_invalid',
          message: 'auth.device_id_invalid',
        },
      ]);
    },
  );

  it.each(CASES)(
    'reject a device name longer than the limit for $name',
    async ({ dto, body }) => {
      const error = await failureOf(dto, {
        ...body,
        deviceName: 'a'.repeat(DEVICE_NAME_MAX_LENGTH + 1),
      });

      expect(error.fieldErrors).toEqual([
        {
          field: 'deviceName',
          code: 'auth.device_name_invalid',
          message: 'auth.device_name_invalid',
        },
      ]);
    },
  );

  it.each(CASES)(
    'reject an undeclared field for $name',
    async ({ dto, body }) => {
      const error = await failureOf(dto, { ...body, device: 'x' });

      // The pipe is `forbidNonWhitelisted`: a typo is a 400, not a silent drop.
      expect(error.fieldErrors).toEqual([
        expect.objectContaining({
          field: 'device',
          code: 'validation.whitelistValidation',
        }),
      ]);
    },
  );

  it('accepts a UUID and the mobile 32-char hex id', () => {
    expect(DEVICE_ID_PATTERN.test('3f1a2b3c-4d5e-4f60-8a9b-0c1d2e3f4a5b')).toBe(
      true,
    );
    expect(DEVICE_ID_PATTERN.test('a'.repeat(32))).toBe(true);
  });
});
