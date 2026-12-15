import { IsIn, IsString, Matches, MaxLength, MinLength } from 'class-validator';

/**
 * Platforms a push token may be registered for. A const array + derived union
 * (never a TS `enum`), shared by `@IsIn` here and the Prisma `DevicePlatform`
 * enum in `prisma/schema.prisma`. Android is the only client today; adding
 * `ios` later is one array entry plus one enum label in a migration.
 */
export const DEVICE_PLATFORMS = ['android'] as const;
export type DevicePlatform = (typeof DEVICE_PLATFORMS)[number];

/**
 * Shortest accepted FCM registration token. Real tokens are ~150-200 chars;
 * the bound only rejects empty or obviously truncated values.
 */
export const DEVICE_TOKEN_MIN_LENGTH = 20;

/**
 * Longest accepted FCM registration token. Google does not publish a hard
 * ceiling and tokens have grown over time, so this is a generous abuse guard,
 * not a format claim.
 */
export const DEVICE_TOKEN_MAX_LENGTH = 4096;

/**
 * Opaque FCM token charset: base64url plus the legacy `:` separator and `.`.
 * No whitespace is allowed, so a token is never trimmed: leading/trailing
 * spaces are a 400 instead of silently changing the value we later send to.
 */
export const DEVICE_TOKEN_PATTERN = /^[A-Za-z0-9._:-]+$/;

/**
 * Registers (or re-registers) the push token of the current device.
 *
 * Deliberately minimal: the owning user and the session come from the verified
 * access token, and the FCM adapter only needs the token + platform. A device
 * label or app version would be optional metadata no client reads yet, so they
 * are not declared here (an undeclared field is a 400 under the global
 * `whitelist + forbidNonWhitelisted` pipe).
 */
export class RegisterDeviceDto {
  /**
   * FCM registration token. Stored as-is (the sender needs the raw value) and
   * never echoed back, logged, or put in an error message.
   */
  @IsString()
  @MinLength(DEVICE_TOKEN_MIN_LENGTH, { message: 'push.device_token_invalid' })
  @MaxLength(DEVICE_TOKEN_MAX_LENGTH, { message: 'push.device_token_invalid' })
  @Matches(DEVICE_TOKEN_PATTERN, { message: 'push.device_token_invalid' })
  token: string;

  /** Client platform; gates which provider may later send to this token. */
  @IsIn([...DEVICE_PLATFORMS], { message: 'push.device_platform_invalid' })
  platform: DevicePlatform;
}
