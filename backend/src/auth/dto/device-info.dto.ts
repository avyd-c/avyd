import { IsOptional, IsString, Matches, MaxLength } from 'class-validator';

/**
 * Opaque device id: 8-64 chars of `[A-Za-z0-9._:-]`. A UUID (the implicit id a
 * session gets when the client sends none) and the mobile app's 32-char hex id
 * both match. It is stored on the session and echoed in the token `did` claim;
 * it is never used for authorization.
 */
export const DEVICE_ID_PATTERN = /^[A-Za-z0-9._:-]{8,64}$/;

/** Longest accepted client label for a device, in characters. */
export const DEVICE_NAME_MAX_LENGTH = 100;

/**
 * Client-supplied identity of the device a login opens a session for.
 *
 * Shared by every route that can open a session (password, employee and OTP
 * login) exactly like `PaginationQueryDto` is shared by list queries: the
 * global pipe is `whitelist + forbidNonWhitelisted`, so the fields must be
 * declared once here instead of drifting per DTO.
 *
 * Both fields are optional on purpose. A client that sends neither keeps
 * working unchanged: the session is an "implicit device" whose device id is
 * the session id itself, which is also how sessions created before this
 * contract migrate on their next refresh (no forced mass logout).
 */
export class DeviceInfoDto {
  /**
   * Stable id the client generates once per install and reuses across logins.
   * Absent means "implicit device": the server uses the session id.
   */
  @IsOptional()
  @IsString()
  @Matches(DEVICE_ID_PATTERN, { message: 'auth.device_id_invalid' })
  deviceId?: string;

  /**
   * Human label shown in the session list, e.g. `Android` or `Chrome on
   * macOS`. Free-form; the server never parses it.
   */
  @IsOptional()
  @IsString()
  @MaxLength(DEVICE_NAME_MAX_LENGTH, { message: 'auth.device_name_invalid' })
  deviceName?: string;
}
