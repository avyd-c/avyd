import {
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { Cache } from '@nestjs/cache-manager';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { createHash, randomUUID, timingSafeEqual } from 'crypto';
import { guardRedis } from 'src/common/utils/redis-guard.util';
import { accessTokenTtlMs } from '../access-token-ttl';
import { payloadType } from '../interfaces/jwt-payload.interface';
import { isAccountAccessRevoked } from '../strategies/jwt.strategy';
import { SessionService } from './session.service';
import { REFRESH_COOKIE_MAX_AGE } from './auth-cookie.service';

export interface AuthSubject {
  id: string;
  ownerId: string;
  role: payloadType['role'];
  phonenumber?: string;
  username?: string;
  /**
   * Employee capability claim (#257), read from the employee row at issuance.
   * Owners/admins omit it: they are never capability-limited, and the claim is
   * never accepted from the client.
   */
  capabilities?: payloadType['capabilities'];
}

/** Client-supplied identity of the device a session belongs to. */
export interface DeviceInfo {
  deviceId?: string;
  deviceName?: string;
  /** `User-Agent` captured at login; free-form, already truncated by the caller. */
  userAgent?: string;
}

/** A verified refresh token: its owner and the device session it opens. */
export interface VerifiedRefreshToken {
  userId: string;
  sessionId: string;
  /**
   * Device id carried by the token, or undefined for a token minted before
   * device ids existed. The implicit device is then the session id.
   */
  deviceId?: string;
}

/** One session's live fingerprint. Rotation overwrites it; logout deletes it. */
const refreshKey = (userId: string, sessionId: string) =>
  `refresh:${userId}:${sessionId}`;

/**
 * The fingerprint the latest rotation replaced. It stays verifiable briefly
 * so two tabs sharing one cookie jar do not kill the session when they
 * refresh concurrently: the loser retries with the just-rotated-out token.
 */
const previousRefreshKey = (userId: string, sessionId: string) =>
  `refresh-prev:${userId}:${sessionId}`;

/**
 * Pre-multi-session fingerprint (`refresh:${userId}`, one per user). Nothing
 * reads it anymore; sign-out-everywhere deletes it so a deploy that introduced
 * per-session keys leaves no orphan keys behind.
 */
const legacyRefreshKey = (userId: string) => `refresh:${userId}`;

/**
 * Tenant-wide suspension flag. An owner is its own tenant and every employee
 * carries the owner's id in their token, so one key closes every access token
 * for that business without enumerating its employees.
 */
const suspendedTenantKey = (ownerId: string) => `bl_owner:${ownerId}`;

/**
 * 7 days in milliseconds. The cookie lifetime is the single source of truth,
 * so the fingerprint may never outlive it.
 */
export const REFRESH_TTL_MS = REFRESH_COOKIE_MAX_AGE * 1000;

/**
 * How long the replaced fingerprint still verifies after a rotation. Short on
 * purpose: it only covers the concurrent-retry race, not a stolen token.
 */
export const ROTATION_GRACE_MS = 30_000;

/** SHA-256 hex fingerprint; the raw refresh token is never persisted. */
export function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

function fingerprintsEqual(a: string, b: string): boolean {
  const aBuf = Buffer.from(a, 'utf8');
  const bBuf = Buffer.from(b, 'utf8');
  return aBuf.length === bBuf.length && timingSafeEqual(aBuf, bBuf);
}

@Injectable()
export class TokenService {
  constructor(
    @Inject(CACHE_MANAGER) private cache: Cache,
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
    // `SessionService` hashes with this service's `hashRefreshToken`, so the two
    // import each other. `forwardRef` is what makes that safe: it is the house
    // pattern (see `menu.repository.ts`) and it keeps the provider resolvable
    // whatever order the two modules happen to evaluate in.
    @Inject(forwardRef(() => SessionService))
    private readonly sessionService: SessionService,
  ) {
    // Fail fast in production: a missing or shared refresh secret silently
    // collapses key separation between access and refresh tokens.
    if (process.env.NODE_ENV === 'production') {
      const access = this.config.get<string>('JWT_ACCESS_SECRET');
      const refresh = this.config.get<string>('JWT_REFRESH_SECRET');
      if (!refresh) {
        throw new Error('JWT_REFRESH_SECRET is required in production');
      }
      if (refresh === access) {
        throw new Error(
          'JWT_REFRESH_SECRET must differ from JWT_ACCESS_SECRET in production',
        );
      }
    }
  }

  /**
   * Issues an access + refresh pair. `sessionId` is the device session the
   * pair belongs to: logins omit it (a new session opens), refreshes pass back
   * the verified one so the session — and every other device — survives.
   * `device` is the client-supplied device identity: logins forward it from
   * the body, refreshes carry the verified device id forward.
   */
  async generateTokens(
    subject: AuthSubject,
    sessionId: string = randomUUID(),
    device: DeviceInfo = {},
  ) {
    const { id, ownerId, role, phonenumber, username, capabilities } = subject;

    const payload: payloadType = {
      userId: id,
      ownerId,
      phonenumber,
      username,
      role,
    };
    // Only an employee subject carries capabilities; owner/admin tokens stay
    // exactly as they were, even if a caller handed us a claim.
    if (role === 'employee' && capabilities !== undefined) {
      payload.capabilities = capabilities;
    }

    // The access token names the session it belongs to (`sid`) so a route can
    // tell which listed row is the caller's own. `did` is the device id when
    // the client sent one; absent means the implicit device is `sid`.
    const accessToken = this.jwtService.sign(
      { ...payload, sid: sessionId, did: device.deviceId },
      {
        secret: this.config.get<string>('JWT_ACCESS_SECRET'),
        expiresIn: this.config.get<string>('JWT_ACCESS_EXPIRES_IN') || '15m',
      },
    );

    // The session id stays stable (`jti`) so the device keeps its session
    // across rotations, while a per-issuance `nonce` keeps every issuance
    // unique: two issuances in the same second must still differ, otherwise
    // rotation cannot invalidate the previous token. `did` rides along so a
    // refresh can carry the device id forward.
    const refreshToken = this.jwtService.sign(
      {
        ...payload,
        did: device.deviceId,
        jti: sessionId,
        nonce: randomUUID(),
      },
      {
        secret:
          this.config.get<string>('JWT_REFRESH_SECRET') ||
          this.config.get<string>('JWT_ACCESS_SECRET'),
        expiresIn: this.config.get<string>('JWT_REFRESH_EXPIRES_IN') || '7d',
      },
    );

    // Rotation keeps the session id stable while invalidating the previous
    // token: the fingerprint it replaces stays verifiable for a short grace
    // window, so a concurrent retry with the just-rotated-out token does not
    // read as a theft. Fail-closed: a session whose fingerprint was never
    // stored could never be verified, so a Redis outage must refuse to issue
    // one rather than hand out a token that only looks like a login.
    const previous = await guardRedis(
      () => this.cache.get<string>(refreshKey(id, sessionId)),
      'auth.redis_unavailable',
      'token.service: cache.get previous refresh fingerprint',
    );
    // The grace entry lands BEFORE the current one is overwritten: if the
    // write below fails, the old token still verifies against the untouched
    // current fingerprint instead of reading as a theft.
    if (typeof previous === 'string') {
      await guardRedis(
        () =>
          this.cache.set(
            previousRefreshKey(id, sessionId),
            previous,
            ROTATION_GRACE_MS,
          ),
        'auth.redis_unavailable',
        'token.service: cache.set previous refresh fingerprint',
      );
    }
    await guardRedis(
      () =>
        this.cache.set(
          refreshKey(id, sessionId),
          hashRefreshToken(refreshToken),
          REFRESH_TTL_MS,
        ),
      'auth.redis_unavailable',
      'token.service: cache.set refresh fingerprint',
    );

    // Registration lives here, next to the fingerprint write it describes, so
    // every issued refresh token has exactly one session record behind it and
    // no login route can forget to write one. Re-issuing the same session only
    // rotates its fingerprint: other devices keep their own sessions untouched.
    await this.sessionService.register(id, refreshToken, sessionId, device);

    return { accessToken, refreshToken };
  }

  /**
   * Returns the owner and session id for a valid, current refresh token —
   * including one inside its rotation grace window — and null otherwise. A
   * correctly-signed but unknown token means reuse after rotation (or a forged
   * session): only that session is revoked, so the theft window closes without
   * touching the owner's other devices.
   */
  async verifyRefreshToken(
    token: string,
  ): Promise<VerifiedRefreshToken | null> {
    let payload: payloadType;
    try {
      payload = this.jwtService.verify(token, {
        secret:
          this.config.get<string>('JWT_REFRESH_SECRET') ||
          this.config.get<string>('JWT_ACCESS_SECRET'),
      });
    } catch {
      return null;
    }

    const userId = payload?.userId;
    const sessionId = payload?.jti;
    if (!userId || !sessionId) return null;

    // Logout-all (and admin revocation) puts an account-wide instant in
    // `bl_user`. Without this check a refresh fingerprint written just before
    // the index snapshot could survive the race and reissue a dead session.
    // A token minted after the cutoff is a fresh login and stays usable.
    const revokedAt = await guardRedis(
      () => this.cache.get<unknown>(`bl_user:${userId}`),
      'auth.redis_unavailable',
      'token.service: cache.get account access blacklist',
    );
    const issuedAt = (payload as { iat?: unknown }).iat;
    if (
      isAccountAccessRevoked(
        revokedAt,
        typeof issuedAt === 'number' ? issuedAt : undefined,
      )
    ) {
      return null;
    }

    const stored = await guardRedis(
      () => this.cache.get<string>(refreshKey(userId, sessionId)),
      'auth.redis_unavailable',
      'token.service: cache.get refresh fingerprint',
    );
    if (
      typeof stored === 'string' &&
      fingerprintsEqual(stored, hashRefreshToken(token))
    ) {
      return { userId, sessionId, deviceId: payload.did };
    }

    // The token rotated a moment ago: the replaced fingerprint is still valid
    // inside its grace window, so a concurrent retry must not read as theft.
    // Fail-closed like the read above: an unreadable grace entry cannot be
    // told apart from a theft, so nothing is revoked off a failed read.
    const previous = await guardRedis(
      () => this.cache.get<string>(previousRefreshKey(userId, sessionId)),
      'auth.redis_unavailable',
      'token.service: cache.get previous refresh fingerprint',
    );
    if (
      typeof previous === 'string' &&
      fingerprintsEqual(previous, hashRefreshToken(token))
    ) {
      return { userId, sessionId, deviceId: payload.did };
    }

    // An unknown session — neither fingerprint exists — is simply rejected:
    // there is no session to contain and nothing must be written for it.
    if (typeof stored !== 'string' && typeof previous !== 'string') {
      return null;
    }

    // Reuse after rotation (or a forgery aimed at a live session): the theft
    // is contained to this session only, so the owner's other devices survive.
    // Fail-closed: a revoke that cannot be written leaves a rotated-out (and
    // therefore possibly stolen) token usable, so the theft window stays open.
    await guardRedis(
      () => this.cache.del(refreshKey(userId, sessionId)),
      'auth.redis_unavailable',
      'token.service: cache.del refresh session (reuse revoke)',
    );
    await guardRedis(
      () => this.cache.del(previousRefreshKey(userId, sessionId)),
      'auth.redis_unavailable',
      'token.service: cache.del previous refresh session (reuse revoke)',
    );
    // Best-effort: the store may never have heard of this session (a forged or
    // pre-multi-session token), and logout paths tolerate the same absence.
    try {
      await this.sessionService.revokeSession(userId, sessionId);
    } catch (error) {
      if (!(error instanceof NotFoundException)) throw error;
    }
    return null;
  }

  /**
   * Best-effort session id for sign-out: logout must work even with an expired
   * token, so this decodes without verifying. The result only ever scopes a
   * revocation to the caller's own sessions (the user id comes from the
   * verified access token), so a forged value can delete nothing foreign.
   */
  extractSessionId(token: string): string | null {
    try {
      const decoded: unknown = this.jwtService.decode(token);
      if (typeof decoded !== 'object' || decoded === null) return null;
      const jti = (decoded as { jti?: unknown }).jti;
      return typeof jti === 'string' && jti.length > 0 ? jti : null;
    } catch {
      return null;
    }
  }

  /**
   * Signs one session out. Without a `sessionId` only the access token is
   * blacklisted and every refresh session survives: an access-token-only
   * logout must never kill a sibling device.
   */
  async invalidateTokens(
    userId: string,
    accessToken?: string,
    sessionId?: string,
  ) {
    // Fail-closed: without the blacklist entry a revoked access token keeps
    // working, so the write is refused rather than skipped. The entry lives as
    // long as the token it revokes: a shorter TTL would make the revoked token
    // valid again while it is still unexpired.
    const ttlMs = accessTokenTtlMs(this.config);
    await guardRedis(
      async () => {
        if (accessToken) {
          await this.cache.set(`bl_access:${accessToken}`, true, ttlMs);
        } else {
          await this.cache.set(`bl_user:${userId}`, Date.now(), ttlMs);
        }
      },
      'auth.redis_unavailable',
      'token.service: cache.set access blacklist',
    );
    if (!sessionId) return;
    // Fail-closed: the refresh session must not survive a logout either.
    await guardRedis(
      () => this.cache.del(refreshKey(userId, sessionId)),
      'auth.redis_unavailable',
      'token.service: cache.del refresh session (logout)',
    );
    await guardRedis(
      () => this.cache.del(previousRefreshKey(userId, sessionId)),
      'auth.redis_unavailable',
      'token.service: cache.del previous refresh session (logout)',
    );
    // Best-effort: signing out twice — or with a token the store never heard
    // of — must still succeed once the fingerprints are gone.
    try {
      await this.sessionService.revokeSession(userId, sessionId);
    } catch (error) {
      if (!(error instanceof NotFoundException)) throw error;
    }
  }

  /**
   * Deletes the refresh fingerprints of ONE session. Unlike `invalidateTokens`
   * this never writes the account-wide `bl_user` key: revoking one device must
   * leave every other device signed in.
   *
   * The presented access token is blacklisted for the configured access-token
   * lifetime (like logout) only when the revoked session is the caller's own:
   * revoking a sibling device must not sign this browser out. Without an
   * access token nothing is blacklisted at all — never the whole account.
   */
  async invalidateSession(
    userId: string,
    sessionId: string,
    accessToken?: string,
    isCurrent = false,
  ): Promise<void> {
    if (isCurrent && accessToken) {
      // Fail-closed: without the blacklist entry the caller's access token
      // keeps working after its session was revoked.
      await guardRedis(
        () =>
          this.cache.set(
            `bl_access:${accessToken}`,
            true,
            accessTokenTtlMs(this.config),
          ),
        'auth.redis_unavailable',
        'token.service: cache.set access blacklist (session revoke)',
      );
    }
    await guardRedis(
      () => this.cache.del(refreshKey(userId, sessionId)),
      'auth.redis_unavailable',
      'token.service: cache.del refresh session (revoke)',
    );
    await guardRedis(
      () => this.cache.del(previousRefreshKey(userId, sessionId)),
      'auth.redis_unavailable',
      'token.service: cache.del previous refresh session (revoke)',
    );
  }

  /**
   * Signs the user out everywhere: every listed session's fingerprints die
   * alongside the legacy single-session key. Session records are left to the
   * caller (`SessionService.revokeAll`), which reports how many were live.
   */
  async invalidateAllTokens(
    userId: string,
    accessToken?: string,
    sessionIds: string[] = [],
  ) {
    // Same lifetime as a single logout: the account-wide cutoff must outlive
    // every access token it revokes.
    const ttlMs = accessTokenTtlMs(this.config);
    await guardRedis(
      async () => {
        if (accessToken) {
          await this.cache.set(`bl_access:${accessToken}`, true, ttlMs);
        } else {
          await this.cache.set(`bl_user:${userId}`, Date.now(), ttlMs);
        }
      },
      'auth.redis_unavailable',
      'token.service: cache.set access blacklist',
    );
    for (const sessionId of sessionIds) {
      await guardRedis(
        () => this.cache.del(refreshKey(userId, sessionId)),
        'auth.redis_unavailable',
        'token.service: cache.del refresh session (logout all)',
      );
      await guardRedis(
        () => this.cache.del(previousRefreshKey(userId, sessionId)),
        'auth.redis_unavailable',
        'token.service: cache.del previous refresh session (logout all)',
      );
    }
    await guardRedis(
      () => this.cache.del(legacyRefreshKey(userId)),
      'auth.redis_unavailable',
      'token.service: cache.del legacy refresh session (logout all)',
    );
  }

  /**
   * Revokes every live session of `userId` and returns how many were live:
   * the logout-all sequence, but the account-wide `bl_user` key replaces the
   * single access token. That key stores the revocation instant, so live
   * access tokens (issued before it) are rejected while a fresh login minted
   * afterwards keeps working.
   */
  async revokeAllSessions(userId: string): Promise<number> {
    const sessions = await this.sessionService.listForUser(userId);
    const revoked = await this.sessionService.revokeAll(userId);
    await this.invalidateAllTokens(
      userId,
      undefined,
      sessions.map((session) => session.id),
    );
    return revoked;
  }

  /** Drops the account-wide access blacklist so a re-enabled account works. */
  async clearAccountBlacklist(userId: string): Promise<void> {
    await guardRedis(
      () => this.cache.del(`bl_user:${userId}`),
      'auth.redis_unavailable',
      'token.service: cache.del account access blacklist',
    );
  }

  /**
   * Suspends a tenant. The flag is a boolean, not a cutoff: while it exists no
   * token for this owner may pass, including one minted in a race with the
   * admin's deactivation. It lives as long as the longest-lived credential, so
   * it can never expire before a token issued for this tenant; lifting the
   * suspension is the only way to clear it sooner.
   */
  async suspendTenant(ownerId: string): Promise<void> {
    await guardRedis(
      () => this.cache.set(suspendedTenantKey(ownerId), true, REFRESH_TTL_MS),
      'auth.redis_unavailable',
      'token.service: cache.set tenant suspension',
    );
  }

  /** Lifts a tenant suspension so fresh logins and refreshes work again. */
  async restoreTenant(ownerId: string): Promise<void> {
    await guardRedis(
      () => this.cache.del(suspendedTenantKey(ownerId)),
      'auth.redis_unavailable',
      'token.service: cache.del tenant suspension',
    );
  }
}
