import { ConfigService } from '@nestjs/config';

/**
 * Access-token lifetime when `JWT_ACCESS_EXPIRES_IN` is unset (or invalid):
 * 15 minutes, the same fallback the access token is signed with.
 */
export const DEFAULT_ACCESS_TOKEN_TTL_MS = 15 * 60 * 1000;

/**
 * The exact grammar `ms@2.1.3` accepts, which is what `jsonwebtoken` uses for
 * a string `expiresIn`: an optionally signed decimal (a leading dot is valid),
 * an optional unit word (case-insensitive, singular or plural), and no other
 * text. Keeping it identical is what makes the derived TTL match the token
 * actually signed.
 */
const DURATION_PATTERN =
  /^(-?(?:\d+)?\.?\d+) *(milliseconds?|msecs?|ms|seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h|days?|d|weeks?|w|years?|yrs?|y)?$/i;

/** `ms` refuses longer input, so such a value signs a token with no expiry. */
const MAX_DURATION_LENGTH = 100;

const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const WEEK_MS = 7 * DAY_MS;
/** `ms` counts a year as 365.25 days; the derived TTL must agree. */
const YEAR_MS = 365.25 * DAY_MS;

/** Milliseconds in one `ms` unit, or `null` for an unknown unit. */
function unitToMs(unit: string): number | null {
  switch (unit) {
    case 'years':
    case 'year':
    case 'yrs':
    case 'yr':
    case 'y':
      return YEAR_MS;
    case 'weeks':
    case 'week':
    case 'w':
      return WEEK_MS;
    case 'days':
    case 'day':
    case 'd':
      return DAY_MS;
    case 'hours':
    case 'hour':
    case 'hrs':
    case 'hr':
    case 'h':
      return HOUR_MS;
    case 'minutes':
    case 'minute':
    case 'mins':
    case 'min':
    case 'm':
      return MINUTE_MS;
    case 'seconds':
    case 'second':
    case 'secs':
    case 'sec':
    case 's':
      return SECOND_MS;
    case 'milliseconds':
    case 'millisecond':
    case 'msecs':
    case 'msec':
    case 'ms':
      return 1;
    default:
      return null;
  }
}

/**
 * Parses an `ms`-style duration (`500ms`, `900s`, `15m`, `1h`, `2 days`,
 * `1w`, `.5h`) into milliseconds, returning `fallbackMs` for an empty,
 * malformed or non-positive value.
 *
 * It mirrors the grammar `jsonwebtoken` accepts for `expiresIn`, so a derived
 * lifetime always matches the token actually signed. Falling back is
 * deliberate: the value is deployment configuration, and a typo must never
 * make a revocation entry expire before the token it revokes.
 */
export function parseDurationMs(
  value: string | undefined,
  fallbackMs: number,
): number {
  if (!value || value.length > MAX_DURATION_LENGTH) return fallbackMs;
  const match = DURATION_PATTERN.exec(value);
  if (!match) return fallbackMs;
  const unitMs = unitToMs((match[2] ?? 'ms').toLowerCase());
  if (unitMs === null) return fallbackMs;
  const parsed = Number(match[1]) * unitMs;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallbackMs;
}

/**
 * The single access-token lifetime derived from `JWT_ACCESS_EXPIRES_IN`.
 *
 * The access-token blacklist TTL and the access cookie lifetime both read
 * this: a revoked token must not become valid again when its blacklist entry
 * expires, and the cookie must not be dropped while the token inside it is
 * still valid.
 */
export function accessTokenTtlMs(config: ConfigService): number {
  return parseDurationMs(
    config.get<string>('JWT_ACCESS_EXPIRES_IN'),
    DEFAULT_ACCESS_TOKEN_TTL_MS,
  );
}
