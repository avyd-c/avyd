import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { CACHE_MANAGER, Cache } from '@nestjs/cache-manager';
import { I18nService } from 'nestjs-i18n';
import { guardRedis } from 'src/common/utils/redis-guard.util';
import { SessionView } from '../dto/sessions-response.dto';
import { REFRESH_COOKIE_MAX_AGE } from './auth-cookie.service';
import { hashRefreshToken } from './token.service';

/**
 * cache-manager TTLs are milliseconds. A session may never outlive the refresh
 * cookie that carries its token, so the cookie lifetime is the single source
 * of truth instead of a second 7-day literal here.
 */
const SESSION_TTL_MS = REFRESH_COOKIE_MAX_AGE * 1000;

/** Per-user index of the session ids that may still be used. */
const sessionsKey = (userId: string) => `sessions:${userId}`;
/** One session record. */
const sessionKey = (sessionId: string) => `session:${sessionId}`;

interface SessionRecord {
  userId: string;
  /** SHA-256 fingerprint; the raw refresh token is never persisted. */
  refreshTokenHash: string;
  createdAt: string;
  lastUsedAt: string;
  revoked: boolean;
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
   */
  async register(
    userId: string,
    refreshToken: string,
    sessionId: string,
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
      };
      // The index read lands before the record rewrite: a failed index read
      // must leave the stored fingerprint exactly as it was.
      await this.appendToIndex(userId, sessionId);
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
    };
    // Same ordering as the rotation path: the index entry for a record whose
    // write then fails is simply skipped when listing, and the next register
    // for that session heals it.
    await this.appendToIndex(userId, sessionId);
    await this.writeRecord(record, sessionId);

    return this.toView(sessionId, record);
  }

  /** The caller's live sessions. Always an array, `[]` when there are none. */
  async listForUser(userId: string): Promise<SessionView[]> {
    const sessionIds = await this.readIndex(userId);
    const sessions: SessionView[] = [];

    for (const sessionId of sessionIds) {
      const record = await this.readRecord(sessionId);
      if (!record || record.userId !== userId || record.revoked) continue;
      sessions.push(this.toView(sessionId, record));
    }

    return sessions;
  }

  /**
   * Revokes every live session of `userId` and returns how many were live.
   *
   * Idempotent by design: signing out twice resolves `0` rather than failing,
   * and only this user's records are ever read or written.
   */
  async revokeAll(userId: string): Promise<number> {
    const sessionIds = await this.readIndex(userId);
    let revokedCount = 0;

    for (const sessionId of sessionIds) {
      const record = await this.readRecord(sessionId);
      if (!record || record.userId !== userId || record.revoked) continue;
      await this.writeRecord({ ...record, revoked: true }, sessionId);
      revokedCount += 1;
    }

    // Fail-closed: an index that survives the revoke would keep listing
    // sessions the caller has been told are gone.
    await guardRedis(
      () => this.cache.del(sessionsKey(userId)),
      this.i18n.t('auth.redis_unavailable'),
      'session.service: cache.del session index (revoke all)',
    );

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
    const remaining = (await this.readIndex(userId)).filter(
      (id) => id !== sessionId,
    );
    await this.writeIndex(userId, remaining);
  }

  private async appendToIndex(
    userId: string,
    sessionId: string,
  ): Promise<void> {
    const sessionIds = await this.readIndex(userId);
    if (!sessionIds.includes(sessionId)) {
      await this.writeIndex(userId, [...sessionIds, sessionId]);
    }
  }

  private async readIndex(userId: string): Promise<string[]> {
    // Fail-closed: a session store that cannot be read must not report "no
    // sessions", which would look like a successful revoke-all.
    const raw = await guardRedis(
      () => this.cache.get<unknown>(sessionsKey(userId)),
      this.i18n.t('auth.redis_unavailable'),
      'session.service: cache.get session index',
    );
    const parsed = this.parseJson<unknown>(raw, []);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is string => typeof id === 'string');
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

  private async writeIndex(
    userId: string,
    sessionIds: string[],
  ): Promise<void> {
    await guardRedis(
      () =>
        this.cache.set(
          sessionsKey(userId),
          JSON.stringify(sessionIds),
          SESSION_TTL_MS,
        ),
      this.i18n.t('auth.redis_unavailable'),
      'session.service: cache.set session index',
    );
  }

  private toView(sessionId: string, record: SessionRecord): SessionView {
    return {
      id: sessionId,
      createdAt: record.createdAt,
      lastUsedAt: record.lastUsedAt || record.createdAt,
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
