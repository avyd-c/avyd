import {
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { __resetRedisGuardLogThrottle } from 'src/common/utils/redis-guard.util';
import { REFRESH_COOKIE_MAX_AGE } from './auth-cookie.service';
import { hashRefreshToken } from './token.service';
import { SessionService } from './session.service';

const ownerId = randomUUID();
const otherUserId = randomUUID();

interface StoredSession {
  userId: string;
  refreshTokenHash: string;
  createdAt: string;
  lastUsedAt: string;
  revoked: boolean;
}

/** In-memory stand-in for the Redis-backed Cache. */
function memoryCache() {
  const store = new Map<string, unknown>();
  return {
    get: jest.fn(
      (key: string): Promise<unknown> =>
        Promise.resolve(store.get(key) ?? null),
    ),
    set: jest.fn((key: string, value: unknown): Promise<void> => {
      store.set(key, value);
      return Promise.resolve();
    }),
    del: jest.fn((key: string): Promise<void> => {
      store.delete(key);
      return Promise.resolve();
    }),
    __store: store,
  };
}

function setup() {
  const cache = memoryCache();
  const i18n = { t: jest.fn((key: string) => key) };
  const service = new SessionService(cache as never, i18n as never);
  return { service, cache, i18n };
}

function indexOf(
  cache: ReturnType<typeof memoryCache>,
  userId: string,
): string[] {
  return JSON.parse(
    cache.__store.get(`sessions:${userId}`) as string,
  ) as string[];
}

function recordOf(
  cache: ReturnType<typeof memoryCache>,
  sessionId: string,
): StoredSession {
  return JSON.parse(
    cache.__store.get(`session:${sessionId}`) as string,
  ) as StoredSession;
}

/** Puts an index straight into the store, bypassing `register`. */
function seedIndex(
  cache: ReturnType<typeof memoryCache>,
  userId: string,
  sessionIds: string[],
) {
  cache.__store.set(`sessions:${userId}`, JSON.stringify(sessionIds));
}

describe('SessionService', () => {
  beforeEach(() => {
    // The redis guard throttles its log line process-wide, and the outage must
    // stay out of the test output.
    __resetRedisGuardLogThrottle();
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('register', () => {
    it('stores the refresh fingerprint, never the raw token', async () => {
      const { service, cache } = setup();

      const view = await service.register(
        ownerId,
        'a-raw-refresh-token',
        'sid-a',
      );

      expect(view.id).toBe('sid-a');
      const record = recordOf(cache, 'sid-a');
      expect(record.refreshTokenHash).toBe(
        hashRefreshToken('a-raw-refresh-token'),
      );
      expect(record.refreshTokenHash).not.toBe('a-raw-refresh-token');
    });

    it('writes one record and one index entry, living as long as the refresh cookie', async () => {
      const { service, cache } = setup();

      const view = await service.register(ownerId, 'r1', 'sid-a');

      expect(indexOf(cache, ownerId)).toEqual(['sid-a']);
      expect(cache.set).toHaveBeenCalledWith(
        `session:${view.id}`,
        expect.any(String),
        REFRESH_COOKIE_MAX_AGE * 1000,
      );
      expect(cache.set).toHaveBeenCalledWith(
        `sessions:${ownerId}`,
        JSON.stringify(['sid-a']),
        REFRESH_COOKIE_MAX_AGE * 1000,
      );
    });

    it('appends a second device instead of closing the first', async () => {
      const { service, cache } = setup();

      const first = await service.register(ownerId, 'r1', 'sid-a');
      const second = await service.register(ownerId, 'r2', 'sid-b');

      // Two devices, two live sessions: the second login rotates nothing.
      expect(indexOf(cache, ownerId)).toEqual([first.id, second.id]);
      expect(recordOf(cache, first.id).revoked).toBe(false);
      expect(recordOf(cache, second.id).revoked).toBe(false);
      await expect(service.listForUser(ownerId)).resolves.toEqual([
        expect.objectContaining({ id: first.id }),
        expect.objectContaining({ id: second.id }),
      ]);
    });

    it('rotates the fingerprint in place when the same session re-issues', async () => {
      const { service, cache } = setup();
      const view = await service.register(ownerId, 'r1', 'sid-a');

      const rotated = await service.register(ownerId, 'r2', 'sid-a');

      // Same session, new fingerprint: no duplicate index entry, and the
      // creation instant is preserved while last use advances.
      expect(rotated.id).toBe('sid-a');
      expect(indexOf(cache, ownerId)).toEqual(['sid-a']);
      const record = recordOf(cache, 'sid-a');
      expect(record.refreshTokenHash).toBe(hashRefreshToken('r2'));
      expect(record.createdAt).toBe(view.createdAt);
      expect(Number.isNaN(Date.parse(record.lastUsedAt))).toBe(false);
    });

    it('never resurrects a revoked session', async () => {
      const { service, cache, i18n } = setup();
      await service.register(ownerId, 'r1', 'sid-a');
      await service.revokeSession(ownerId, 'sid-a');
      cache.set.mockClear();

      let thrown: unknown;
      try {
        await service.register(ownerId, 'r2', 'sid-a');
      } catch (error: unknown) {
        thrown = error;
      }

      // Rotation verifies the fingerprint first, so re-registering a revoked
      // session means a replay, not a refresh: it stays dead.
      expect(thrown).toBeInstanceOf(NotFoundException);
      expect(i18n.t).toHaveBeenCalledWith('auth.session_not_found');
      expect(recordOf(cache, 'sid-a').refreshTokenHash).toBe(
        hashRefreshToken('r1'),
      );
      expect(cache.set).not.toHaveBeenCalled();
    });

    it('reports a foreign session id as absent and mutates nothing', async () => {
      const { service, cache, i18n } = setup();
      await service.register(otherUserId, 'theirs', 'sid-theirs');
      // Scope the write assertion to the call under test: `register`
      // legitimately wrote this record a moment ago.
      cache.set.mockClear();

      let thrown: unknown;
      try {
        await service.register(ownerId, 'mine', 'sid-theirs');
      } catch (error: unknown) {
        thrown = error;
      }

      // A foreign session is missing, never forbidden: the caller learns
      // nothing about another user's session, and the record is untouched.
      expect(thrown).toBeInstanceOf(NotFoundException);
      expect(i18n.t).toHaveBeenCalledWith('auth.session_not_found');
      expect(recordOf(cache, 'sid-theirs').refreshTokenHash).toBe(
        hashRefreshToken('theirs'),
      );
      expect(cache.set).not.toHaveBeenCalled();
    });

    it('never revokes records of another user', async () => {
      const { service, cache } = setup();
      const theirs = await service.register(
        otherUserId,
        'theirs',
        'sid-theirs',
      );

      await service.register(ownerId, 'mine', 'sid-mine');

      expect(recordOf(cache, theirs.id).revoked).toBe(false);
      expect(indexOf(cache, otherUserId)).toEqual([theirs.id]);
    });

    it('reports createdAt as lastUsedAt for a session nobody used yet', async () => {
      const { service } = setup();

      const view = await service.register(ownerId, 'r1', 'sid-a');

      expect(typeof view.id).toBe('string');
      expect(view.id).toBe('sid-a');
      expect(Number.isNaN(Date.parse(view.createdAt))).toBe(false);
      // Never null: the contract's clients get no null branch.
      expect(view.lastUsedAt).toBe(view.createdAt);
    });
  });

  describe('listForUser', () => {
    it('lists the live sessions of the caller', async () => {
      const { service } = setup();
      const first = await service.register(ownerId, 'r1', 'sid-a');
      const second = await service.register(ownerId, 'r2', 'sid-b');

      const sessions = await service.listForUser(ownerId);

      expect(sessions).toEqual([
        {
          id: first.id,
          createdAt: first.createdAt,
          lastUsedAt: first.createdAt,
        },
        {
          id: second.id,
          createdAt: second.createdAt,
          lastUsedAt: second.createdAt,
        },
      ]);
    });

    it('never lists the session of another user', async () => {
      const { service } = setup();
      const theirs = await service.register(
        otherUserId,
        'theirs',
        'sid-theirs',
      );

      const sessions = await service.listForUser(ownerId);

      // Only the caller's own sessions are returned: the request is scoped by
      // userId, so another user's session is absent, never merely sorted away.
      expect(sessions).toEqual([]);
      expect(
        sessions.find((session) => session.id === theirs.id),
      ).toBeUndefined();
    });

    it('drops an index entry whose record belongs to another user', async () => {
      const { service, cache } = setup();
      const theirs = await service.register(
        otherUserId,
        'theirs',
        'sid-theirs',
      );
      seedIndex(cache, ownerId, [theirs.id]);

      const sessions = await service.listForUser(ownerId);

      expect(sessions).toEqual([]);
    });

    it('excludes revoked sessions', async () => {
      const { service, cache } = setup();
      const view = await service.register(ownerId, 'r1', 'sid-a');
      cache.__store.set(
        `session:${view.id}`,
        JSON.stringify({ ...recordOf(cache, view.id), revoked: true }),
      );

      await expect(service.listForUser(ownerId)).resolves.toEqual([]);
    });

    it('returns an empty array, never null, when nothing is live', async () => {
      const { service } = setup();

      const sessions = await service.listForUser(ownerId);

      expect(Array.isArray(sessions)).toBe(true);
      expect(sessions).toEqual([]);
    });

    it('reads a record the cache already deserialised', async () => {
      const { service, cache } = setup();
      const sessionId = randomUUID();
      cache.__store.set(`sessions:${ownerId}`, [sessionId]);
      cache.__store.set(`session:${sessionId}`, {
        userId: ownerId,
        refreshTokenHash: 'h',
        createdAt: '2026-01-01T00:00:00.000Z',
        lastUsedAt: '',
        revoked: false,
      });

      const sessions = await service.listForUser(ownerId);

      expect(sessions).toHaveLength(1);
      expect(sessions[0].id).toBe(sessionId);
      // lastUsedAt is never null, even when the stored value is empty.
      expect(sessions[0].lastUsedAt).toBe('2026-01-01T00:00:00.000Z');
    });
  });

  describe('revokeAll', () => {
    it('revokes every live session of that user and clears the index', async () => {
      const { service, cache } = setup();
      const first = await service.register(ownerId, 'r1', 'sid-a');
      const second = await service.register(ownerId, 'r2', 'sid-b');

      const revoked = await service.revokeAll(ownerId);

      expect(revoked).toBe(2);
      expect(recordOf(cache, first.id).revoked).toBe(true);
      expect(recordOf(cache, second.id).revoked).toBe(true);
      expect(cache.__store.has(`sessions:${ownerId}`)).toBe(false);
      await expect(service.listForUser(ownerId)).resolves.toEqual([]);
    });

    it('resolves 0 and does not throw when nothing is live', async () => {
      const { service, cache } = setup();
      await service.register(ownerId, 'r1', 'sid-a');
      await service.revokeAll(ownerId);
      cache.set.mockClear();

      await expect(service.revokeAll(ownerId)).resolves.toBe(0);

      // Idempotent: signing out twice must not rewrite anything.
      expect(cache.set).not.toHaveBeenCalled();
    });

    it('never touches records of another user', async () => {
      const { service, cache } = setup();
      const theirs = await service.register(
        otherUserId,
        'theirs',
        'sid-theirs',
      );
      await service.register(ownerId, 'mine', 'sid-mine');

      await expect(service.revokeAll(ownerId)).resolves.toBe(1);

      expect(recordOf(cache, theirs.id).revoked).toBe(false);
      expect(indexOf(cache, otherUserId)).toEqual([theirs.id]);
    });
  });

  describe('revokeSession', () => {
    it('revokes a session of the caller and drops it from the index', async () => {
      const { service, cache } = setup();
      const first = await service.register(ownerId, 'r1', 'sid-a');
      await service.register(ownerId, 'r2', 'sid-b');

      // Only the revoked session leaves the index: the sibling stays live.
      await service.revokeSession(ownerId, first.id);

      expect(recordOf(cache, first.id).revoked).toBe(true);
      expect(indexOf(cache, ownerId)).toEqual(['sid-b']);
      await expect(service.listForUser(ownerId)).resolves.toEqual([
        expect.objectContaining({ id: 'sid-b' }),
      ]);
    });

    it('reports a foreign session as absent and mutates nothing', async () => {
      const { service, cache, i18n } = setup();
      const theirs = await service.register(
        otherUserId,
        'theirs',
        'sid-theirs',
      );
      // Scope the write assertion to the call under test: `register` legitimately
      // wrote this record a moment ago.
      cache.set.mockClear();

      let thrown: unknown;
      try {
        await service.revokeSession(ownerId, theirs.id);
      } catch (error: unknown) {
        thrown = error;
      }

      // A foreign resource is reported as missing, never as forbidden: the
      // caller learns nothing about another user's session, and the record is
      // left exactly as it was.
      expect(thrown).toBeInstanceOf(NotFoundException);
      expect((thrown as NotFoundException).getStatus()).toBe(404);
      expect(i18n.t).toHaveBeenCalledWith('auth.session_not_found');
      expect(recordOf(cache, theirs.id).revoked).toBe(false);
      expect(indexOf(cache, otherUserId)).toEqual([theirs.id]);
      expect(cache.set).not.toHaveBeenCalledWith(
        `session:${theirs.id}`,
        expect.any(String),
        expect.any(Number),
      );
    });

    it('reports an unknown session as absent', async () => {
      const { service, cache } = setup();

      await expect(
        service.revokeSession(ownerId, randomUUID()),
      ).rejects.toBeInstanceOf(NotFoundException);

      expect(cache.set).not.toHaveBeenCalled();
    });

    it('reports an already revoked session as absent', async () => {
      const { service, cache } = setup();
      const view = await service.register(ownerId, 'r1', 'sid-a');
      await service.revokeSession(ownerId, view.id);
      cache.set.mockClear();

      await expect(
        service.revokeSession(ownerId, view.id),
      ).rejects.toBeInstanceOf(NotFoundException);

      expect(cache.set).not.toHaveBeenCalled();
    });
  });

  describe('redis failures', () => {
    it('surfaces a failed record write instead of reporting a registered session', async () => {
      const { service, cache, i18n } = setup();
      // The index write lands first, so the failing write is the record.
      cache.set
        .mockImplementationOnce(() => Promise.resolve())
        .mockRejectedValueOnce(new Error('Connection is closed.'));

      await expect(service.register(ownerId, 'r1', 'sid-a')).rejects.toThrow(
        ServiceUnavailableException,
      );

      // A session nothing can list would be a session that cannot be revoked.
      expect(cache.set).toHaveBeenCalled();
      expect(i18n.t).toHaveBeenCalledWith('auth.redis_unavailable');
    });

    it('fails the register when the index cannot be read', async () => {
      const { service, cache } = setup();
      cache.__store.set(
        'session:sid-a',
        JSON.stringify({
          userId: ownerId,
          refreshTokenHash: 'h',
          createdAt: '2026-01-01T00:00:00.000Z',
          lastUsedAt: '2026-01-01T00:00:00.000Z',
          revoked: false,
        }),
      );
      cache.get
        .mockImplementationOnce(() =>
          Promise.resolve(cache.__store.get('session:sid-a')),
        )
        .mockImplementationOnce(() =>
          Promise.reject(new Error('Connection is closed.')),
        );

      await expect(service.register(ownerId, 'r2', 'sid-a')).rejects.toThrow(
        ServiceUnavailableException,
      );

      // The record is only rewritten after the index read succeeds: a failed
      // index read must leave the stored fingerprint exactly as it was.
      expect(cache.set).not.toHaveBeenCalled();
    });

    it('never leaks the raw driver error or the refresh token to the caller', async () => {
      const { service, cache } = setup();
      cache.set.mockRejectedValueOnce(
        new Error('READONLY You cannot write against a readonly replica'),
      );

      let thrown: unknown;
      try {
        await service.register(ownerId, 'a-raw-refresh-token', 'sid-a');
      } catch (error: unknown) {
        thrown = error;
      }

      expect(thrown).toBeInstanceOf(ServiceUnavailableException);
      const failure = thrown as ServiceUnavailableException;
      expect(failure.getStatus()).toBe(503);
      expect(failure.message).toBe('auth.redis_unavailable');
      expect(failure.message).not.toContain('READONLY');
      expect(failure.message).not.toContain('a-raw-refresh-token');
    });
  });
});
