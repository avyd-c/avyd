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
  deviceId?: string;
  deviceName?: string;
  userAgent?: string;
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

    it('reports createdAt as lastSeenAt for a session nobody used yet', async () => {
      const { service } = setup();

      const view = await service.register(ownerId, 'r1', 'sid-a');

      expect(view.id).toBe('sid-a');
      expect(Number.isNaN(Date.parse(view.createdAt))).toBe(false);
      expect(view.lastSeenAt).toBe(view.createdAt);
      expect(view.current).toBe(false);
    });

    it('stores the device identity the login supplies', async () => {
      const { service, values } = setup();

      const view = await service.register(ownerId, 'r1', 'sid-a', {
        deviceId: 'device-1',
        deviceName: 'Chrome on macOS',
        userAgent: 'Mozilla/5.0',
      });

      expect(view.deviceId).toBe('device-1');
      expect(view.deviceName).toBe('Chrome on macOS');
      expect(view.userAgent).toBe('Mozilla/5.0');
      const record = recordOf(values, 'sid-a');
      expect(record.deviceId).toBe('device-1');
      expect(record.deviceName).toBe('Chrome on macOS');
      expect(record.userAgent).toBe('Mozilla/5.0');
    });

    it('falls back to the session id when the client sends no device id', async () => {
      const { service, values } = setup();

      const view = await service.register(ownerId, 'r1', 'sid-a');

      // Implicit device: `deviceId` is never null on the wire.
      expect(view.deviceId).toBe('sid-a');
      expect(view.deviceName).toBeNull();
      expect(view.userAgent).toBeNull();
      expect(recordOf(values, 'sid-a').deviceId).toBe('sid-a');
    });

    it('keeps the stored device fields when a rotation carries none', async () => {
      const { service, values } = setup();
      await service.register(ownerId, 'r1', 'sid-a', {
        deviceId: 'device-1',
        deviceName: 'Chrome',
        userAgent: 'Mozilla/5.0',
      });

      await service.register(ownerId, 'r2', 'sid-a');

      // A refresh request has no body: it must not erase what the login knew.
      const record = recordOf(values, 'sid-a');
      expect(record.deviceId).toBe('device-1');
      expect(record.deviceName).toBe('Chrome');
      expect(record.userAgent).toBe('Mozilla/5.0');
    });

    it('updates only the device fields a rotation actually carries', async () => {
      const { service, values } = setup();
      await service.register(ownerId, 'r1', 'sid-a', {
        deviceId: 'device-1',
        deviceName: 'Chrome',
        userAgent: 'Mozilla/5.0',
      });

      await service.register(ownerId, 'r2', 'sid-a', {
        deviceName: 'Firefox',
      });

      const record = recordOf(values, 'sid-a');
      expect(record.deviceId).toBe('device-1');
      expect(record.deviceName).toBe('Firefox');
      expect(record.userAgent).toBe('Mozilla/5.0');
    });
  });

  describe('listForUser', () => {
    it('lists the live sessions of the caller', async () => {
      const { service } = setup();
      const first = await service.register(ownerId, 'r1', 'sid-a');
      const second = await service.register(ownerId, 'r2', 'sid-b');

      const sessions = await service.listForUser(ownerId);

      expect(sessions).toHaveLength(2);
      expect(sessions).toEqual(
        expect.arrayContaining([
          {
            id: first.id,
            deviceId: first.id,
            deviceName: null,
            userAgent: null,
            createdAt: first.createdAt,
            lastSeenAt: first.createdAt,
            current: false,
          },
          {
            id: second.id,
            deviceId: second.id,
            deviceName: null,
            userAgent: null,
            createdAt: second.createdAt,
            lastSeenAt: second.createdAt,
            current: false,
          },
        ]),
      );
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
        {
          id: 'sid-old',
          // A record written before device ids existed reads as an implicit
          // device: no forced logout, no null on the wire.
          deviceId: 'sid-old',
          deviceName: null,
          userAgent: null,
          createdAt: '2026-01-01T00:00:00.000Z',
          lastSeenAt: '2026-01-01T00:00:00.000Z',
          current: false,
        },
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
      expect(sessions[0].deviceId).toBe(sessionId);
      expect(sessions[0].lastSeenAt).toBe('2026-01-01T00:00:00.000Z');
    });

    it('marks the caller current session and no other', async () => {
      const { service } = setup();
      await service.register(ownerId, 'r1', 'sid-a');
      await service.register(ownerId, 'r2', 'sid-b');

      const sessions = await service.listForUser(ownerId, 'sid-b');

      expect(sessions).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: 'sid-a', current: false }),
          expect.objectContaining({ id: 'sid-b', current: true }),
        ]),
      );
      // Exactly one row can be current.
      expect(sessions.filter((session) => session.current)).toHaveLength(1);
    });

    it('marks no row current for a legacy access token without a session id', async () => {
      const { service } = setup();
      await service.register(ownerId, 'r1', 'sid-a');

      const sessions = await service.listForUser(ownerId);

      expect(sessions.every((session) => session.current === false)).toBe(true);
    });

    it('lists the most recently seen session first', async () => {
      const { service, values, sets } = setup();
      seedIndex(sets, ownerId, ['sid-older', 'sid-newer']);
      values.set(
        'session:sid-older',
        JSON.stringify({
          userId: ownerId,
          refreshTokenHash: 'h',
          createdAt: '2026-01-01T00:00:00.000Z',
          lastUsedAt: '2026-01-01T00:00:00.000Z',
          revoked: false,
        }),
      );
      values.set(
        'session:sid-newer',
        JSON.stringify({
          userId: ownerId,
          refreshTokenHash: 'h',
          createdAt: '2026-02-01T00:00:00.000Z',
          lastUsedAt: '2026-02-01T00:00:00.000Z',
          revoked: false,
        }),
      );

      const sessions = await service.listForUser(ownerId);

      expect(sessions.map((session) => session.id)).toEqual([
        'sid-newer',
        'sid-older',
      ]);
    });

    it('breaks a lastSeenAt tie by session id', async () => {
      const { service, values, sets } = setup();
      seedIndex(sets, ownerId, ['sid-b', 'sid-a']);
      for (const id of ['sid-b', 'sid-a']) {
        values.set(
          `session:${id}`,
          JSON.stringify({
            userId: ownerId,
            refreshTokenHash: 'h',
            createdAt: '2026-01-01T00:00:00.000Z',
            lastUsedAt: '2026-01-01T00:00:00.000Z',
            revoked: false,
          }),
        );
      }

      const sessions = await service.listForUser(ownerId);

      expect(sessions.map((session) => session.id)).toEqual(['sid-a', 'sid-b']);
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
