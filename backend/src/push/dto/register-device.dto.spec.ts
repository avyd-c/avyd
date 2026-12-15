import 'reflect-metadata';
import { AppValidationPipe } from 'src/common/pipes/app-validation.pipe';
import { AppValidationException } from 'src/common/response/app-validation.exception';
import {
  DEVICE_TOKEN_MAX_LENGTH,
  DEVICE_TOKEN_MIN_LENGTH,
  RegisterDeviceDto,
} from './register-device.dto';

/**
 * The token format is the HTTP gate for registration: runs the real global
 * pipe (`whitelist + forbidNonWhitelisted + transform`) so an over-long, badly
 * shaped or space-padded token is a 400 carrying its i18n key, and an
 * undeclared field is rejected instead of silently dropped.
 */

function setup() {
  // Identity translation: assertions stay on keys, never on sentences.
  return new AppValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    translate: (key: string) => key,
  });
}

async function bind(body: Record<string, unknown>): Promise<RegisterDeviceDto> {
  return (await setup().transform(body, {
    type: 'body',
    metatype: RegisterDeviceDto,
  })) as RegisterDeviceDto;
}

async function failureOf(
  body: Record<string, unknown>,
): Promise<AppValidationException> {
  const failure = setup().transform(body, {
    type: 'body',
    metatype: RegisterDeviceDto,
  });
  await expect(failure).rejects.toBeInstanceOf(AppValidationException);
  const error: unknown = await failure.catch((e: unknown) => e);
  return error as AppValidationException;
}

/** A token of exactly `length` chars from the accepted charset. */
function tokenOf(length: number): string {
  return 'a'.repeat(length);
}

describe('RegisterDeviceDto', () => {
  it('accepts a well-formed token for android', async () => {
    const token = `fcm:${tokenOf(DEVICE_TOKEN_MIN_LENGTH)}._-`;

    const instance = await bind({ token, platform: 'android' });

    expect(instance.token).toBe(token);
    expect(instance.platform).toBe('android');
  });

  it(`accepts the exact length bounds (${DEVICE_TOKEN_MIN_LENGTH}..${DEVICE_TOKEN_MAX_LENGTH})`, async () => {
    await expect(
      bind({ token: tokenOf(DEVICE_TOKEN_MIN_LENGTH), platform: 'android' }),
    ).resolves.toBeInstanceOf(RegisterDeviceDto);
    await expect(
      bind({ token: tokenOf(DEVICE_TOKEN_MAX_LENGTH), platform: 'android' }),
    ).resolves.toBeInstanceOf(RegisterDeviceDto);
  });

  it('rejects a token shorter than the minimum', async () => {
    const error = await failureOf({
      token: tokenOf(DEVICE_TOKEN_MIN_LENGTH - 1),
      platform: 'android',
    });

    expect(error.fieldErrors).toEqual([
      {
        field: 'token',
        code: 'push.device_token_invalid',
        message: 'push.device_token_invalid',
      },
    ]);
  });

  it('rejects a token longer than the maximum', async () => {
    const error = await failureOf({
      token: tokenOf(DEVICE_TOKEN_MAX_LENGTH + 1),
      platform: 'android',
    });

    expect(error.fieldErrors).toEqual([
      expect.objectContaining({
        field: 'token',
        code: 'push.device_token_invalid',
      }),
    ]);
  });

  it('rejects characters outside the FCM charset', async () => {
    const error = await failureOf({
      token: `${tokenOf(DEVICE_TOKEN_MIN_LENGTH)} /`,
      platform: 'android',
    });

    expect(error.fieldErrors).toEqual([
      expect.objectContaining({
        field: 'token',
        code: 'push.device_token_invalid',
      }),
    ]);
  });

  it('never trims: a padded token is a 400, not the trimmed value', async () => {
    const error = await failureOf({
      token: ` ${tokenOf(DEVICE_TOKEN_MIN_LENGTH)}`,
      platform: 'android',
    });

    expect(error.fieldErrors).toEqual([
      expect.objectContaining({
        field: 'token',
        code: 'push.device_token_invalid',
      }),
    ]);
  });

  it('rejects an unsupported platform', async () => {
    const error = await failureOf({
      token: tokenOf(DEVICE_TOKEN_MIN_LENGTH),
      platform: 'ios',
    });

    expect(error.fieldErrors).toEqual([
      {
        field: 'platform',
        code: 'push.device_platform_invalid',
        message: 'push.device_platform_invalid',
      },
    ]);
  });

  it('rejects an undeclared field instead of dropping it', async () => {
    const error = await failureOf({
      token: tokenOf(DEVICE_TOKEN_MIN_LENGTH),
      platform: 'android',
      deviceName: 'Pixel',
    });

    // The pipe is `forbidNonWhitelisted`: device metadata has no column.
    expect(error.fieldErrors).toEqual([
      expect.objectContaining({
        field: 'deviceName',
        code: 'validation.whitelistValidation',
      }),
    ]);
  });
});
