import {
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { __resetRedisGuardLogThrottle } from 'src/common/utils/redis-guard.util';
import { atomicCacheMock } from './atomic-cache.mock';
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

type MockCache = ReturnType<typeof atomicCacheMock>;

function setup() {
  const { cache, values, sets } = atomicCacheMock();
  const i18n = { t: jest.fn((key: string) => key) };
  const service = new SessionService(cache as never, i18n as never);
  return { service, cache, i18n, values, sets };
}

function indexOf(sets: MockCache['sets'], userId: string): string[] {
  return [...(sets.get(`sessions:set:${userId}`) ?? [])];
}

function recordOf(
  values: MockCache['values'],
  sessionId: string,
): StoredSession {
  return JSON.parse(
    values.get(`session:${sessionId}`) as string,
  ) as StoredSession;
}

/** Puts a member straight into the Redis Set, bypassing `register`. */
function seedIndex(sets: MockCache['sets'], userId: string, ids: string[]) {
  const members = sets.get(`sessions:set:${userId}`) ?? new Set<string>();
  ids.forEach((id) => members.add(id));
  sets.set(`sessions:set:${userId}`, members);
}

describe('SessionService', () => {
  beforeEach(() => {
    __resetRedisGuardLogThrottle();
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('register', () => {
    it('stores the refresh fingerprint, never the raw token', async () => {
      const { service, values } = setup();

      const view = await service.register(
        ownerId,
        'a-raw-refresh-token',
        'sid-a',
      );

      expect(view.id).toBe('sid-a');
      const record = recordOf(values, 'sid-a');
      expect(record.refreshTokenHash).toBe(
        hashRefreshToken('a-raw-refresh-token'),
      );
      expect(record.refreshTokenHash).not.toBe('a-raw-refresh-token');
    });

    it('writes one record and one Set member, living as long as the refresh cookie', async () => {
      const { service, cache, sets } = setup();

      const view = await service.register(ownerId, 'r1', 'sid-a');

      expect(indexOf(sets, ownerId)).toEqual(['sid-a']);
      expect(cache.set).toHaveBeenCalledWith(
        `session:${view.id}`,
        expect.any(String),
        REFRESH_COOKIE_MAX_AGE * 1000,
      );
      expect(cache.eval).toHaveBeenCalledWith(expect.any(String), {
        keys: [`sessions:set:${ownerId}`],
        arguments: ['sid-a', String(REFRESH_COOKIE_MAX_AGE * 1000)],
      });
    });

    it('keeps both devices when two logins interleave', async () => {
      const { service, sets } = setup();

      await Promise.all([
        service.register(ownerId, 'r1', 'sid-a'),
        service.register(ownerId, 'r2', 'sid-b'),
      ]);

      expect(indexOf(sets, ownerId).sort()).toEqual(['sid-a', 'sid-b']);
      await expect(service.listForUser(ownerId)).resolves.toHaveLength(2);
    });

    it('appends a second device instead of closing the first', async () => {
      const { service, values, sets } = setup();

      const first = await service.register(ownerId, 'r1', 'sid-a');
      const second = await service.register(ownerId, 'r2', 'sid-b');

      expect(indexOf(sets, ownerId)).toEqual([first.id, second.id]);
      expect(recordOf(values, first.id).revoked).toBe(false);
      expect(recordOf(values, second.id).revoked).toBe(false);
    });

    it('rotates the fingerprint in place when the same session re-issues', async () => {
      const { service, values, sets } = setup();
      const view = await service.register(ownerId, 'r1', 'sid-a');

      const rotated = await service.register(ownerId, 'r2', 'sid-a');

      expect(rotated.id).toBe('sid-a');
      expect(indexOf(sets, ownerId)).toEqual(['sid-a']);
      const record = recordOf(values, 'sid-a');
      expect(record.refreshTokenHash).toBe(hashRefreshToken('r2'));
      expect(record.createdAt).toBe(view.createdAt);
      expect(Number.isNaN(Date.parse(record.lastUsedAt))).toBe(false);
    });

    it('never resurrects a revoked session', async () => {
      const { service, cache, values, i18n } = setup();
      await service.register(ownerId, 'r1', 'sid-a');
      await service.revokeSession(ownerId, 'sid-a');
      cache.set.mockClear();

      let thrown: unknown;
      try {
        await service.register(ownerId, 'r2', 'sid-a');
      } catch (error: unknown) {
        thrown = error;
      }

      expect(thrown).toBeInstanceOf(NotFoundException);
      expect(i18n.t).toHaveBeenCalledWith('auth.session_not_found');
      expect(recordOf(values, 'sid-a').refreshTokenHash).toBe(
        hashRefreshToken('r1'),
      );
      expect(cache.set).not.toHaveBeenCalled();
    });

    it('reports a foreign session id as absent and mutates nothing', async () => {
      const { service, cache, values, i18n } = setup();
      await service.register(otherUserId, 'theirs', 'sid-theirs');
      cache.set.mockClear();

      let thrown: unknown;
      try {
        await service.register(ownerId, 'mine', 'sid-theirs');
      } catch (error: unknown) {
        thrown = error;
      }

      expect(thrown).toBeInstanceOf(NotFoundException);
      expect(i18n.t).toHaveBeenCalledWith('auth.session_not_found');
      expect(recordOf(values, 'sid-theirs').refreshTokenHash).toBe(
        hashRefreshToken('theirs'),
      );
      expect(cache.set).not.toHaveBeenCalled();
    });

    it('never revokes records of another user', async () => {
      const { service, values, sets } = setup();
      const theirs = await service.register(
        otherUserId,
        'theirs',
        'sid-theirs',
      );

      await service.register(ownerId, 'mine', 'sid-mine');

      expect(recordOf(values, theirs.id).revoked).toBe(false);
      expect(indexOf(sets, otherUserId)).toEqual([theirs.id]);
    });

    it('reports createdAt as lastUsedAt for a session nobody used yet', async () => {
      const { service } = setup();

      const view = await service.register(ownerId, 'r1', 'sid-a');

      expect(view.id).toBe('sid-a');
      expect(Number.isNaN(Date.parse(view.createdAt))).toBe(false);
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

      expect(sessions).toEqual([]);
      expect(
        sessions.find((session) => session.id === theirs.id),
      ).toBeUndefined();
    });

    it('skips an index entry whose record belongs to another user', async () => {
      const { service, sets } = setup();
      const theirs = await service.register(
        otherUserId,
        'theirs',
        'sid-theirs',
      );
      seedIndex(sets, ownerId, [theirs.id]);

      await expect(service.listForUser(ownerId)).resolves.toEqual([]);
    });

    it('excludes revoked sessions', async () => {
      const { service, values } = setup();
      const view = await service.register(ownerId, 'r1', 'sid-a');
      values.set(
        `session:${view.id}`,
        JSON.stringify({ ...recordOf(values, view.id), revoked: true }),
      );

      await expect(service.listForUser(ownerId)).resolves.toEqual([]);
    });

    it('returns an empty array, never null, when nothing is live', async () => {
      const { service } = setup();

      await expect(service.listForUser(ownerId)).resolves.toEqual([]);
    });

    it('migrates a legacy JSON-array index into the Set once', async () => {
      const { service, values, sets } = setup();
      values.set(
        `session:sid-old`,
        JSON.stringify({
          userId: ownerId,
          refreshTokenHash: 'h',
          createdAt: '2026-01-01T00:00:00.000Z',
          lastUsedAt: '2026-01-01T00:00:00.000Z',
          revoked: false,
        }),
      );
      values.set(`sessions:${ownerId}`, JSON.stringify(['sid-old']));

      await expect(service.listForUser(ownerId)).resolves.toEqual([
        expect.objectContaining({ id: 'sid-old' }),
      ]);
      expect(indexOf(sets, ownerId)).toEqual(['sid-old']);
      expect(values.has(`sessions:${ownerId}`)).toBe(false);
      await expect(service.revokeAll(ownerId)).resolves.toBe(1);
    });

    it('reads a record the cache already deserialised', async () => {
      const { service, values, sets } = setup();
      const sessionId = randomUUID();
      seedIndex(sets, ownerId, [sessionId]);
      values.set(`session:${sessionId}`, {
        userId: ownerId,
        refreshTokenHash: 'h',
        createdAt: '2026-01-01T00:00:00.000Z',
        lastUsedAt: '',
        revoked: false,
      });

      const sessions = await service.listForUser(ownerId);

      expect(sessions).toHaveLength(1);
      expect(sessions[0].id).toBe(sessionId);
      expect(sessions[0].lastUsedAt).toBe('2026-01-01T00:00:00.000Z');
    });
  });

  describe('revokeAll', () => {
    it('revokes every live session of that user and clears the index', async () => {
      const { service, values, sets } = setup();
      const first = await service.register(ownerId, 'r1', 'sid-a');
      const second = await service.register(ownerId, 'r2', 'sid-b');

      const revoked = await service.revokeAll(ownerId);

      expect(revoked).toBe(2);
      expect(recordOf(values, first.id).revoked).toBe(true);
      expect(recordOf(values, second.id).revoked).toBe(true);
      expect(indexOf(sets, ownerId)).toEqual([]);
      await expect(service.listForUser(ownerId)).resolves.toEqual([]);
    });

    it('takes a session registered concurrently before the snapshot', async () => {
      const { service, cache, values } = setup();
      const first = await service.register(ownerId, 'r1', 'sid-a');
      const originalEval = cache.eval.getMockImplementation();
      cache.eval.mockImplementationOnce(async (...args) => {
        // A second device lands in the Set between the caller's list and the
        // revoke-all snapshot: the snapshot must still contain it.
        await service.register(ownerId, 'r2', 'sid-b');
        return (await originalEval?.(...args)) as number;
      });

      await expect(service.revokeAll(ownerId)).resolves.toBe(2);

      expect(recordOf(values, first.id).revoked).toBe(true);
      expect(recordOf(values, 'sid-b').revoked).toBe(true);
    });

    it('resolves 0 and does not throw when nothing is live', async () => {
      const { service, cache } = setup();
      await service.register(ownerId, 'r1', 'sid-a');
      await service.revokeAll(ownerId);
      cache.set.mockClear();

      await expect(service.revokeAll(ownerId)).resolves.toBe(0);

      expect(cache.set).not.toHaveBeenCalled();
    });

    it('never touches records of another user', async () => {
      const { service, values, sets } = setup();
      const theirs = await service.register(
        otherUserId,
        'theirs',
        'sid-theirs',
      );
      await service.register(ownerId, 'mine', 'sid-mine');

      await expect(service.revokeAll(ownerId)).resolves.toBe(1);

      expect(recordOf(values, theirs.id).revoked).toBe(false);
      expect(indexOf(sets, otherUserId)).toEqual([theirs.id]);
    });
  });

  describe('revokeSession', () => {
    it('revokes a session of the caller and drops it from the index', async () => {
      const { service, values, sets } = setup();
      const first = await service.register(ownerId, 'r1', 'sid-a');
      await service.register(ownerId, 'r2', 'sid-b');

      await service.revokeSession(ownerId, first.id);

      expect(recordOf(values, first.id).revoked).toBe(true);
      expect(indexOf(sets, ownerId)).toEqual(['sid-b']);
      await expect(service.listForUser(ownerId)).resolves.toEqual([
        expect.objectContaining({ id: 'sid-b' }),
      ]);
    });

    it('reports a foreign session as absent and mutates nothing', async () => {
      const { service, cache, values, sets, i18n } = setup();
      const theirs = await service.register(
        otherUserId,
        'theirs',
        'sid-theirs',
      );
      cache.set.mockClear();

      let thrown: unknown;
      try {
        await service.revokeSession(ownerId, theirs.id);
      } catch (error: unknown) {
        thrown = error;
      }

      expect(thrown).toBeInstanceOf(NotFoundException);
      expect((thrown as NotFoundException).getStatus()).toBe(404);
      expect(i18n.t).toHaveBeenCalledWith('auth.session_not_found');
      expect(recordOf(values, theirs.id).revoked).toBe(false);
      expect(indexOf(sets, otherUserId)).toEqual([theirs.id]);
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
      cache.set.mockRejectedValueOnce(new Error('Connection is closed.'));

      await expect(service.register(ownerId, 'r1', 'sid-a')).rejects.toThrow(
        ServiceUnavailableException,
      );

      expect(cache.set).toHaveBeenCalled();
      expect(i18n.t).toHaveBeenCalledWith('auth.redis_unavailable');
    });

    it('fails the register when the index add cannot run', async () => {
      const { service, cache, values } = setup();
      values.set(
        'session:sid-a',
        JSON.stringify({
          userId: ownerId,
          refreshTokenHash: 'h',
          createdAt: '2026-01-01T00:00:00.000Z',
          lastUsedAt: '2026-01-01T00:00:00.000Z',
          revoked: false,
        }),
      );
      cache.eval.mockRejectedValueOnce(new Error('Connection is closed.'));

      await expect(service.register(ownerId, 'r2', 'sid-a')).rejects.toThrow(
        ServiceUnavailableException,
      );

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
