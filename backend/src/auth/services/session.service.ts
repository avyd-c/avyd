import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { CACHE_MANAGER, Cache } from '@nestjs/cache-manager';
import { I18nService } from 'nestjs-i18n';
import { guardRedis } from 'src/common/utils/redis-guard.util';
import {
  evalAtomic,
  SESSION_ADD_SCRIPT,
  SESSION_LIST_SCRIPT,
  SESSION_REMOVE_SCRIPT,
  SESSION_TAKE_SCRIPT,
} from './redis-script.util';
import { SessionView } from '../dto/sessions-response.dto';
import { REFRESH_COOKIE_MAX_AGE } from './auth-cookie.service';
import { hashRefreshToken, type DeviceInfo } from './token.service';

/**
 * cache-manager TTLs are milliseconds. A session may never outlive the refresh
 * cookie that carries its token, so the cookie lifetime is the single source
 * of truth instead of a second 7-day literal here.
 */
const SESSION_TTL_MS = REFRESH_COOKIE_MAX_AGE * 1000;

/**
 * Per-user index of the session ids that may still be used. The old JSON-array
 * key is deliberately left under its original name: it is read and migrated
 * once, instead of being treated as a Set (which a WRONGTYPE error would make
 * every auth route fail until the old key expired).
 */
const sessionsKey = (userId: string) => `sessions:set:${userId}`;
const legacySessionsKey = (userId: string) => `sessions:${userId}`;
/** One session record. */
const sessionKey = (sessionId: string) => `session:${sessionId}`;

interface SessionRecord {
  userId: string;
  /** SHA-256 fingerprint; the raw refresh token is never persisted. */
  refreshTokenHash: string;
  createdAt: string;
  lastUsedAt: string;
  revoked: boolean;
  /**
   * Stable device id. Absent on a record written before device ids existed,
   * so readers treat the session id as the implicit device id.
   */
  deviceId?: string;
  /** Client label for the device, when the client sent one. */
  deviceName?: string;
  /** `User-Agent` captured at login, when the header was present. */
  userAgent?: string;
}

/**
 * Multi-live session store, kept in Redis next to the auth tokens it describes.
 *
 * Sessions are registered when a refresh token is issued, so the store is
 * written from one place (`TokenService.generateTokens`) rather than from each
 * login route. Ownership is enforced here: a session that does not belong to
 * the caller is reported as absent, never as forbidden.
 *
 * Each device holds its own session: the session id is the refresh token's
 * `jti` and stays stable across that device's rotations. Refreshing one
 * session rotates only its fingerprint, and logging out revokes one session or
 * all of them — never a sibling by accident.
 */
@Injectable()
export class SessionService {
  constructor(
    @Inject(CACHE_MANAGER) private readonly cache: Cache,
    private readonly i18n: I18nService,
  ) {}

  /**
   * Opens a session for a freshly issued refresh token, or rotates the
   * fingerprint of the session a refresh re-issued. The index only ever
   * appends: a second device never closes the first.
   *
   * Device fields are write-once-ish: a rotation that carries none (a refresh
   * request has no body) keeps what the login stored, and an absent device id
   * falls back to the session id (the implicit device).
   */
  async register(
    userId: string,
    refreshToken: string,
    sessionId: string,
    device: DeviceInfo = {},
  ): Promise<SessionView> {
    const now = new Date().toISOString();
    const existing = await this.readRecord(sessionId);
    if (existing) {
      // A session that does not belong to the caller is absent, never
      // forbidden, so the caller cannot probe for a foreign session.
      if (existing.userId !== userId) {
        throw new NotFoundException(this.i18n.t('auth.session_not_found'));
      }
      // A revoked session never comes back: rotation verifies the fingerprint
      // first, so re-registering one means a replay, not a refresh.
      if (existing.revoked) {
        throw new NotFoundException(this.i18n.t('auth.session_not_found'));
      }
      const record: SessionRecord = {
        ...existing,
        refreshTokenHash: hashRefreshToken(refreshToken),
        lastUsedAt: now,
        // A legacy record gains its implicit device id on its next rotation,
        // which is why no forced mass logout is needed for this contract.
        deviceId: device.deviceId ?? existing.deviceId ?? sessionId,
        deviceName: device.deviceName ?? existing.deviceName,
        userAgent: device.userAgent ?? existing.userAgent,
      };
      // The index read lands before the record rewrite: a failed index read
      // must leave the stored fingerprint exactly as it was.
      await this.addToIndex(userId, sessionId);
      await this.writeRecord(record, sessionId);
      return this.toView(sessionId, record);
    }

    const record: SessionRecord = {
      userId,
      refreshTokenHash: hashRefreshToken(refreshToken),
      createdAt: now,
      // Never null: a session nobody has used yet reports the instant it was
      // created, so clients need no null branch.
      lastUsedAt: now,
      revoked: false,
      // Implicit device: a client that sent no device id is identified by the
      // session id, so `deviceId` is never empty on the wire.
      deviceId: device.deviceId ?? sessionId,
      deviceName: device.deviceName,
      userAgent: device.userAgent,
    };
    // Same ordering as the rotation path: the index entry for a record whose
    // write then fails is simply skipped when listing, and the next register
    // for that session heals it.
    await this.addToIndex(userId, sessionId);
    await this.writeRecord(record, sessionId);

    return this.toView(sessionId, record);
  }

  /**
   * The caller's live sessions, most recently seen first. `currentSessionId`
   * is the caller's access-token `sid`, so exactly one row can be `current`;
   * a legacy access token carries no `sid` and marks none.
   */
  async listForUser(
    userId: string,
    currentSessionId?: string,
  ): Promise<SessionView[]> {
    const sessionIds = await this.readIndex(userId);
    const sessions: SessionView[] = [];

    for (const sessionId of sessionIds) {
      const record = await this.readRecord(sessionId);
      if (!record || record.userId !== userId || record.revoked) continue;
      sessions.push(this.toView(sessionId, record, currentSessionId));
    }

    // Newest first. The id breaks ties so two sessions registered in the same
    // millisecond still list deterministically.
    const seenAt = (session: SessionView): number => {
      const parsed = Date.parse(session.lastSeenAt);
      return Number.isNaN(parsed) ? 0 : parsed;
    };
    return sessions.sort((a, b) => {
      const bySeen = seenAt(b) - seenAt(a);
      return bySeen !== 0 ? bySeen : a.id.localeCompare(b.id);
    });
  }

  /**
   * Revokes every live session of `userId` and returns how many were live.
   *
   * Idempotent by design: signing out twice resolves `0` rather than failing,
   * and only this user's records are ever read or written.
   */
  async revokeAll(userId: string): Promise<number> {
    // The snapshot and the index clear happen in one Lua script, so a login
    // that registers in the middle of revoke-all cannot be missed: it is
    // either in the snapshot or added to the (now gone) index afterwards.
    const sessionIds = await this.takeIndex(userId);
    let revokedCount = 0;

    for (const sessionId of sessionIds) {
      const record = await this.readRecord(sessionId);
      if (!record || record.userId !== userId || record.revoked) continue;
      await this.writeRecord({ ...record, revoked: true }, sessionId);
      revokedCount += 1;
    }

    return revokedCount;
  }

  /** Revokes one session of `userId`. */
  async revokeSession(userId: string, sessionId: string): Promise<void> {
    const record = await this.readRecord(sessionId);
    // Missing, already revoked or another user's: all reported identically, so
    // the caller cannot probe for a foreign session, and nothing is written.
    if (!record || record.userId !== userId || record.revoked) {
      throw new NotFoundException(this.i18n.t('auth.session_not_found'));
    }

    await this.writeRecord({ ...record, revoked: true }, sessionId);
    await this.removeFromIndex(userId, sessionId);
  }

  /**
   * The index is a Redis Set. SADD is idempotent and concurrent-safe, so two
   * devices logging in at once can never overwrite each other's entry.
   */
  private async addToIndex(userId: string, sessionId: string): Promise<void> {
    await evalAtomic(
      this.cache,
      SESSION_ADD_SCRIPT,
      [sessionsKey(userId)],
      [sessionId, String(SESSION_TTL_MS)],
      this.i18n.t('auth.redis_unavailable'),
      'session.service: redis sadd session index',
    );
  }

  private async removeFromIndex(
    userId: string,
    sessionId: string,
  ): Promise<void> {
    await evalAtomic(
      this.cache,
      SESSION_REMOVE_SCRIPT,
      [sessionsKey(userId)],
      [sessionId],
      this.i18n.t('auth.redis_unavailable'),
      'session.service: redis srem session index',
    );
  }

  private async readIndex(userId: string): Promise<string[]> {
    await this.migrateLegacyIndex(userId);
    const members = await evalAtomic(
      this.cache,
      SESSION_LIST_SCRIPT,
      [sessionsKey(userId)],
      [],
      this.i18n.t('auth.redis_unavailable'),
      'session.service: redis smembers session index',
    );
    if (!Array.isArray(members)) return [];
    return members.filter((id): id is string => typeof id === 'string');
  }

  private async takeIndex(userId: string): Promise<string[]> {
    await this.migrateLegacyIndex(userId);
    const members = await evalAtomic(
      this.cache,
      SESSION_TAKE_SCRIPT,
      [sessionsKey(userId)],
      [],
      this.i18n.t('auth.redis_unavailable'),
      'session.service: redis snapshot and clear session index',
    );
    if (!Array.isArray(members)) return [];
    return members.filter((id): id is string => typeof id === 'string');
  }

  /**
   * Sessions written before the Set migration live in a JSON array under the
   * old key. Copying them into the Set on first read keeps those devices
   * listed and revocable; deleting the old key makes the copy one-shot.
   */
  private async migrateLegacyIndex(userId: string): Promise<void> {
    const raw = await guardRedis(
      () => this.cache.get<unknown>(legacySessionsKey(userId)),
      this.i18n.t('auth.redis_unavailable'),
      'session.service: cache.get legacy session index',
    );
    const parsed = this.parseJson<unknown>(raw, []);
    if (!Array.isArray(parsed)) return;
    for (const id of parsed) {
      if (typeof id !== 'string') continue;
      await this.addToIndex(userId, id);
    }
    if (parsed.length === 0) return;
    await guardRedis(
      () => this.cache.del(legacySessionsKey(userId)),
      this.i18n.t('auth.redis_unavailable'),
      'session.service: cache.del legacy session index',
    );
  }

  private async readRecord(sessionId: string): Promise<SessionRecord | null> {
    const raw = await guardRedis(
      () => this.cache.get<unknown>(sessionKey(sessionId)),
      this.i18n.t('auth.redis_unavailable'),
      'session.service: cache.get session record',
    );
    const record = this.parseJson<SessionRecord | null>(raw, null);
    // An expired or unreadable entry is simply absent, never a live session.
    if (!record || typeof record.userId !== 'string') return null;
    return record;
  }

  private async writeRecord(
    record: SessionRecord,
    sessionId: string,
  ): Promise<void> {
    await guardRedis(
      () =>
        this.cache.set(
          sessionKey(sessionId),
          JSON.stringify(record),
          SESSION_TTL_MS,
        ),
      this.i18n.t('auth.redis_unavailable'),
      'session.service: cache.set session record',
    );
  }

  private toView(
    sessionId: string,
    record: SessionRecord,
    currentSessionId?: string,
  ): SessionView {
    return {
      id: sessionId,
      // Implicit device: a session opened before device ids existed (or
      // without one) reports its own id, so the field is never null.
      deviceId: record.deviceId ?? sessionId,
      deviceName: record.deviceName ?? null,
      userAgent: record.userAgent ?? null,
      createdAt: record.createdAt,
      lastSeenAt: record.lastUsedAt || record.createdAt,
      current: sessionId === currentSessionId,
    };
  }

  /**
   * The cache hands back a JSON string, or the already-deserialised value
   * depending on the store, so both shapes must read the same. An entry that
   * parses to nothing usable is treated as absent instead of crashing a route.
   */
  private parseJson<T>(raw: unknown, fallback: T): T {
    if (raw === null || raw === undefined) return fallback;
    if (typeof raw !== 'string') return raw as T;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }
}
