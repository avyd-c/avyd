import { createHash } from 'crypto';
import {
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { sign } from 'jsonwebtoken';
import { __resetRedisGuardLogThrottle } from 'src/common/utils/redis-guard.util';
import {
  REFRESH_TTL_MS,
  ROTATION_GRACE_MS,
  TokenService,
} from './token.service';

const ACCESS_SECRET = 'test-access-secret';
const REFRESH_SECRET = 'test-refresh-secret';
const USER_ID = '3f1a2b3c-4d5e-4f60-8a9b-0c1d2e3f4a5b';
/** The fixture's `JWT_ACCESS_EXPIRES_IN`: 15 minutes in milliseconds. */
const DEFAULT_ACCESS_TTL_MS = 15 * 60 * 1000;

function configServiceMock(accessExpiresIn: string | undefined = '15m') {
  const values: Record<string, string | undefined> = {
    JWT_ACCESS_SECRET: ACCESS_SECRET,
    JWT_ACCESS_EXPIRES_IN: accessExpiresIn,
    JWT_REFRESH_SECRET: REFRESH_SECRET,
    JWT_REFRESH_EXPIRES_IN: '7d',
  };
  return {
    get: jest.fn((key: string) => values[key]),
  } as unknown as ConfigService;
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

function makeUser(id = USER_ID) {
  return {
    id,
    ownerId: id,
    phonenumber: '09123456789',
    role: 'user' as const,
  };
}

function sessionServiceMock() {
  return {
    register: jest.fn().mockResolvedValue({
      id: 'session-1',
      deviceId: 'session-1',
      deviceName: null,
      userAgent: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      lastSeenAt: '2026-01-01T00:00:00.000Z',
      current: false,
    }),
    revokeSession: jest.fn().mockResolvedValue(undefined),
    listForUser: jest.fn().mockResolvedValue([]),
    revokeAll: jest.fn().mockResolvedValue(0),
  };
}
/** What a log reader could see, flattened. `Logger` takes varargs. */
function loggedText(mock: jest.SpyInstance): string {
  const calls = mock.mock.calls as unknown as unknown[][];
  return calls.map((args) => args.map((a) => String(a)).join(' ')).join('\n');
}

function spyOnErrorLog() {
  // The guard throttles its log line process-wide, so every test reopens the
  // window. Installing the spy here also keeps the raw outage out of the test
  // output.
  __resetRedisGuardLogThrottle();
  return jest
    .spyOn(Logger.prototype, 'error')
    .mockImplementation(() => undefined);
}

/** The session id a refresh token carries. */
function sessionIdOf(jwtService: JwtService, refreshToken: string): string {
  const decoded: unknown = jwtService.decode(refreshToken);
  return (decoded as { jti: string }).jti;
}

/** A correctly signed token whose fingerprint was never stored. */
function forgedToken(
  jwtService: JwtService,
  userId: string,
  sessionId: string,
) {
  return jwtService.sign(
    { userId, ownerId: userId, role: 'user', jti: sessionId },
    { secret: REFRESH_SECRET, expiresIn: '7d' },
  );
}

describe('TokenService', () => {
  let service: TokenService;
  let cache: ReturnType<typeof memoryCache>;
  let jwtService: JwtService;
  let sessionService: ReturnType<typeof sessionServiceMock>;
  let error: ReturnType<typeof spyOnErrorLog>;

  beforeEach(() => {
    cache = memoryCache();
    jwtService = new JwtService({});
    sessionService = sessionServiceMock();
    error = spyOnErrorLog();
    service = new TokenService(
      cache as never,
      jwtService,
      configServiceMock(),
      sessionService as never,
    );
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('generates an access token signed with the access secret', async () => {
    const { accessToken } = await service.generateTokens(makeUser());
    const payload: { userId: string; role: string } = jwtService.verify(
      accessToken,
      { secret: ACCESS_SECRET },
    );
    expect(payload.userId).toBe(USER_ID);
    expect(payload.role).toBe('user');
  });

  it('generates a refresh token signed with the refresh secret (not the access secret)', async () => {
    const { refreshToken } = await service.generateTokens(makeUser());
    // Must verify with the refresh secret ...
    const payload: { userId: string } = jwtService.verify(refreshToken, {
      secret: REFRESH_SECRET,
    });
    expect(payload.userId).toBe(USER_ID);
    // ... and must NOT verify with the access secret.
    expect(() => {
      jwtService.verify(refreshToken, { secret: ACCESS_SECRET });
    }).toThrow();
  });

  it('carries the employee capability claim on both tokens', async () => {
    const tokens = await service.generateTokens({
      id: USER_ID,
      ownerId: USER_ID,
      role: 'employee',
      capabilities: ['orders:read'],
    });
    const access: { capabilities?: string[] } = jwtService.verify(
      tokens.accessToken,
      { secret: ACCESS_SECRET },
    );
    const refresh: { capabilities?: string[] } = jwtService.verify(
      tokens.refreshToken,
      { secret: REFRESH_SECRET },
    );

    expect(access.capabilities).toEqual(['orders:read']);
    expect(refresh.capabilities).toEqual(['orders:read']);
  });

  it('drops a capability claim on an owner token', async () => {
    const { accessToken } = await service.generateTokens({
      ...makeUser(),
      capabilities: ['orders:read'],
    });
    const payload: { capabilities?: string[] } = jwtService.verify(
      accessToken,
      { secret: ACCESS_SECRET },
    );

    expect(payload.capabilities).toBeUndefined();
  });

  it('reuses the given session id as the refresh token jti', async () => {
    const { refreshToken } = await service.generateTokens(
      makeUser(),
      'session-device-a',
    );

    expect(sessionIdOf(jwtService, refreshToken)).toBe('session-device-a');
    expect(sessionService.register).toHaveBeenCalledWith(
      USER_ID,
      refreshToken,
      'session-device-a',
      {},
    );
  });

  it('opens a new session per login by default', async () => {
    const first = await service.generateTokens(makeUser());
    const second = await service.generateTokens(makeUser());

    // Two logins are two devices until proven otherwise: sharing one session
    // id would let the second login rotate away the first.
    expect(sessionIdOf(jwtService, first.refreshToken)).not.toBe(
      sessionIdOf(jwtService, second.refreshToken),
    );
  });

  it('never stores the raw refresh token, only a hash', async () => {
    const { refreshToken } = await service.generateTokens(makeUser());
    const stored = cache.__store.get(
      `refresh:${USER_ID}:${sessionIdOf(jwtService, refreshToken)}`,
    ) as string;
    expect(stored).toBeDefined();
    expect(stored).not.toBe(refreshToken);
    expect(stored).toBe(
      createHash('sha256').update(refreshToken).digest('hex'),
    );
  });

  it('accepts a valid refresh token with its session id', async () => {
    const { refreshToken } = await service.generateTokens(makeUser());
    const sessionId = sessionIdOf(jwtService, refreshToken);

    await expect(service.verifyRefreshToken(refreshToken)).resolves.toEqual({
      userId: USER_ID,
      sessionId,
    });
  });

  it('rejects a refresh token signed with the wrong secret', async () => {
    const forged = sign({ userId: USER_ID }, 'attacker-secret', {
      expiresIn: '7d',
    });
    await expect(service.verifyRefreshToken(forged)).resolves.toBeNull();
  });

  it('rejects an expired refresh token', async () => {
    const expired = sign({ userId: USER_ID }, REFRESH_SECRET, {
      expiresIn: '-10s',
    });
    await expect(service.verifyRefreshToken(expired)).resolves.toBeNull();
  });

  it('rejects a token for an unknown session and deletes nothing', async () => {
    const orphan = forgedToken(jwtService, 'ghost-user', 'ghost-session');

    await expect(service.verifyRefreshToken(orphan)).resolves.toBeNull();

    // There is no session to contain: revoking would invent one, and deleting
    // by user alone would kill a stranger's live sessions.
    expect(sessionService.revokeSession).not.toHaveBeenCalled();
    expect(cache.del).not.toHaveBeenCalled();
  });

  it('rejects a token with no session id and deletes nothing', async () => {
    const legacy = jwtService.sign(
      { userId: USER_ID, ownerId: USER_ID, role: 'user' },
      { secret: REFRESH_SECRET, expiresIn: '7d' },
    );

    await expect(service.verifyRefreshToken(legacy)).resolves.toBeNull();

    expect(sessionService.revokeSession).not.toHaveBeenCalled();
    expect(cache.del).not.toHaveBeenCalled();
  });

  it('registers a session for the refresh token it just issued', async () => {
    const { refreshToken } = await service.generateTokens(makeUser());

    expect(sessionService.register).toHaveBeenCalledTimes(1);
    expect(sessionService.register).toHaveBeenCalledWith(
      USER_ID,
      refreshToken,
      sessionIdOf(jwtService, refreshToken),
      {},
    );
  });

  it('keeps two devices verified at once', async () => {
    const deviceA = await service.generateTokens(makeUser());
    const deviceB = await service.generateTokens(makeUser());

    const sessionA = sessionIdOf(jwtService, deviceA.refreshToken);
    const sessionB = sessionIdOf(jwtService, deviceB.refreshToken);

    await expect(
      service.verifyRefreshToken(deviceA.refreshToken),
    ).resolves.toEqual({ userId: USER_ID, sessionId: sessionA });
    await expect(
      service.verifyRefreshToken(deviceB.refreshToken),
    ).resolves.toEqual({ userId: USER_ID, sessionId: sessionB });
  });

  it('rejects a refresh minted before an account-wide logout cutoff', async () => {
    const login = await service.generateTokens(makeUser());
    // The fingerprint can outlive the index snapshot in a logout-all race: the
    // account-wide cutoff still closes every token issued before it.
    cache.__store.set(`bl_user:${USER_ID}`, Date.now() + 1000);

    await expect(
      service.verifyRefreshToken(login.refreshToken),
    ).resolves.toBeNull();

    expect(cache.del).not.toHaveBeenCalled();
  });

  it('keeps a refresh minted after the account-wide cutoff working', async () => {
    cache.__store.set(`bl_user:${USER_ID}`, Date.now() - 1000);
    const login = await service.generateTokens(makeUser());

    await expect(
      service.verifyRefreshToken(login.refreshToken),
    ).resolves.toEqual({
      userId: USER_ID,
      sessionId: sessionIdOf(jwtService, login.refreshToken),
    });
  });

  it('rotates the same session on refresh without killing its siblings', async () => {
    const login = await service.generateTokens(makeUser());
    const verified = (await service.verifyRefreshToken(login.refreshToken)) as {
      userId: string;
      sessionId: string;
    };

    const rotated = await service.generateTokens(
      makeUser(),
      verified.sessionId,
    );

    // Same session, new token: the sibling from another device is untouched.
    expect(sessionIdOf(jwtService, rotated.refreshToken)).toBe(
      verified.sessionId,
    );
    expect(rotated.refreshToken).not.toBe(login.refreshToken);
    expect(sessionService.register).toHaveBeenLastCalledWith(
      USER_ID,
      rotated.refreshToken,
      verified.sessionId,
      {},
    );
  });

  it('accepts the just-rotated-out token inside the grace window', async () => {
    const login = await service.generateTokens(makeUser());
    const { sessionId } = (await service.verifyRefreshToken(
      login.refreshToken,
    )) as { userId: string; sessionId: string };
    const previousHash = cache.__store.get(
      `refresh:${USER_ID}:${sessionId}`,
    ) as string;

    const rotated = await service.generateTokens(makeUser(), sessionId);

    // The replaced fingerprint is kept briefly under its own key ...
    expect(cache.set).toHaveBeenCalledWith(
      `refresh-prev:${USER_ID}:${sessionId}`,
      previousHash,
      ROTATION_GRACE_MS,
    );
    // ... and still verifies, so a concurrent retry does not read as theft.
    await expect(
      service.verifyRefreshToken(login.refreshToken),
    ).resolves.toEqual({ userId: USER_ID, sessionId });
    await expect(
      service.verifyRefreshToken(rotated.refreshToken),
    ).resolves.toEqual({ userId: USER_ID, sessionId });
  });

  it('detects reuse: a token past its grace window revokes only its session', async () => {
    const login = await service.generateTokens(makeUser());
    const sibling = await service.generateTokens(makeUser());
    const { sessionId } = (await service.verifyRefreshToken(
      login.refreshToken,
    )) as { userId: string; sessionId: string };
    await service.generateTokens(makeUser(), sessionId);
    // The grace window has closed (or the token was never issued): the old
    // token matches neither the current nor the previous fingerprint.
    cache.__store.delete(`refresh-prev:${USER_ID}:${sessionId}`);

    await expect(
      service.verifyRefreshToken(login.refreshToken),
    ).resolves.toBeNull();

    // The theft is contained: this session dies ...
    expect(cache.__store.has(`refresh:${USER_ID}:${sessionId}`)).toBe(false);
    expect(sessionService.revokeSession).toHaveBeenCalledWith(
      USER_ID,
      sessionId,
    );
    // ... and the sibling device keeps working.
    const siblingSession = sessionIdOf(jwtService, sibling.refreshToken);
    await expect(
      service.verifyRefreshToken(sibling.refreshToken),
    ).resolves.toEqual({ userId: USER_ID, sessionId: siblingSession });
    expect(sessionService.revokeSession).not.toHaveBeenCalledWith(
      USER_ID,
      siblingSession,
    );
  });

  it('contains a forged session token to that session only', async () => {
    const deviceA = await service.generateTokens(makeUser());
    const deviceB = await service.generateTokens(makeUser());
    const sessionA = sessionIdOf(jwtService, deviceA.refreshToken);
    const forged = forgedToken(jwtService, USER_ID, sessionA);

    await expect(service.verifyRefreshToken(forged)).resolves.toBeNull();

    // Session A is revoked ...
    expect(sessionService.revokeSession).toHaveBeenCalledWith(
      USER_ID,
      sessionA,
    );
    await expect(
      service.verifyRefreshToken(deviceA.refreshToken),
    ).resolves.toBeNull();
    // ... session B never notices.
    const sessionB = sessionIdOf(jwtService, deviceB.refreshToken);
    await expect(
      service.verifyRefreshToken(deviceB.refreshToken),
    ).resolves.toEqual({ userId: USER_ID, sessionId: sessionB });
  });

  it('logout revokes only that session', async () => {
    const deviceA = await service.generateTokens(makeUser());
    const deviceB = await service.generateTokens(makeUser());
    const sessionA = sessionIdOf(jwtService, deviceA.refreshToken);

    await service.invalidateTokens(USER_ID, 'an-access-token', sessionA);

    expect(cache.set).toHaveBeenCalledWith(
      'bl_access:an-access-token',
      true,
      DEFAULT_ACCESS_TTL_MS,
    );
    expect(sessionService.revokeSession).toHaveBeenCalledWith(
      USER_ID,
      sessionA,
    );
    await expect(
      service.verifyRefreshToken(deviceA.refreshToken),
    ).resolves.toBeNull();
    const sessionB = sessionIdOf(jwtService, deviceB.refreshToken);
    await expect(
      service.verifyRefreshToken(deviceB.refreshToken),
    ).resolves.toEqual({ userId: USER_ID, sessionId: sessionB });
  });

  it('logout without a session id blacklists access but keeps every session', async () => {
    const deviceA = await service.generateTokens(makeUser());
    const deviceB = await service.generateTokens(makeUser());

    await service.invalidateTokens(USER_ID, 'an-access-token');

    // An access-token-only logout must never kill a sibling device.
    expect(cache.del).not.toHaveBeenCalled();
    expect(sessionService.revokeSession).not.toHaveBeenCalled();
    const sessionA = sessionIdOf(jwtService, deviceA.refreshToken);
    const sessionB = sessionIdOf(jwtService, deviceB.refreshToken);
    await expect(
      service.verifyRefreshToken(deviceA.refreshToken),
    ).resolves.toEqual({ userId: USER_ID, sessionId: sessionA });
    await expect(
      service.verifyRefreshToken(deviceB.refreshToken),
    ).resolves.toEqual({ userId: USER_ID, sessionId: sessionB });
  });

  it('logout tolerates a session the store never heard of', async () => {
    sessionService.revokeSession.mockRejectedValueOnce(
      new NotFoundException('auth.session_not_found'),
    );

    await expect(
      service.invalidateTokens(USER_ID, 'an-access-token', 'ghost-session'),
    ).resolves.toBeUndefined();

    // The fingerprints are still deleted: only the missing record is forgiven.
    expect(cache.del).toHaveBeenCalledWith(`refresh:${USER_ID}:ghost-session`);
  });

  it('logout-all clears every listed session plus the legacy single key', async () => {
    const deviceA = await service.generateTokens(makeUser());
    const deviceB = await service.generateTokens(makeUser());
    const sessionA = sessionIdOf(jwtService, deviceA.refreshToken);
    const sessionB = sessionIdOf(jwtService, deviceB.refreshToken);
    cache.__store.set(`refresh:${USER_ID}`, 'legacy-fingerprint');

    await service.invalidateAllTokens(USER_ID, 'an-access-token', [
      sessionA,
      sessionB,
    ]);

    await expect(
      service.verifyRefreshToken(deviceA.refreshToken),
    ).resolves.toBeNull();
    await expect(
      service.verifyRefreshToken(deviceB.refreshToken),
    ).resolves.toBeNull();
    expect(cache.__store.has(`refresh:${USER_ID}`)).toBe(false);
    expect(cache.set).toHaveBeenCalledWith(
      'bl_access:an-access-token',
      true,
      DEFAULT_ACCESS_TTL_MS,
    );
  });

  it('logout-all with no listed sessions still clears the legacy single key', async () => {
    cache.__store.set(`refresh:${USER_ID}`, 'legacy-fingerprint');

    await service.invalidateAllTokens(USER_ID, 'an-access-token', []);

    expect(cache.__store.has(`refresh:${USER_ID}`)).toBe(false);
  });

  describe('account-wide revocation', () => {
    it('revokes every listed session and blacklists the account', async () => {
      const deviceA = await service.generateTokens(makeUser());
      const deviceB = await service.generateTokens(makeUser());
      const sessionA = sessionIdOf(jwtService, deviceA.refreshToken);
      const sessionB = sessionIdOf(jwtService, deviceB.refreshToken);
      cache.__store.set(`refresh-prev:${USER_ID}:${sessionA}`, 'previous');
      sessionService.listForUser.mockResolvedValue([
        { id: sessionA, createdAt: '', lastSeenAt: '' },
        { id: sessionB, createdAt: '', lastSeenAt: '' },
      ]);
      sessionService.revokeAll.mockResolvedValue(2);

      await expect(service.revokeAllSessions(USER_ID)).resolves.toBe(2);

      expect(sessionService.listForUser).toHaveBeenCalledWith(USER_ID);
      expect(sessionService.revokeAll).toHaveBeenCalledWith(USER_ID);
      expect(cache.set).toHaveBeenCalledWith(
        `bl_user:${USER_ID}`,
        expect.any(Number),
        DEFAULT_ACCESS_TTL_MS,
      );
      // The stamp is the revocation instant, not a boolean: a token issued
      // after it (a fresh login) must not be rejected.
      expect(cache.__store.get(`bl_user:${USER_ID}`)).toBeGreaterThanOrEqual(
        Date.now() - 1000,
      );
      expect(cache.__store.has(`refresh:${USER_ID}:${sessionA}`)).toBe(false);
      expect(cache.__store.has(`refresh:${USER_ID}:${sessionB}`)).toBe(false);
      expect(cache.__store.has(`refresh-prev:${USER_ID}:${sessionA}`)).toBe(
        false,
      );
    });

    it('clears the account-wide access blacklist', async () => {
      cache.__store.set(`bl_user:${USER_ID}`, true);

      await service.clearAccountBlacklist(USER_ID);

      expect(cache.__store.has(`bl_user:${USER_ID}`)).toBe(false);
    });
  });

  describe('tenant suspension', () => {
    it('sets a tenant-wide flag that JwtStrategy reads for every employee', async () => {
      await service.suspendTenant(USER_ID);

      // The flag outlives every token: it must not expire while a refresh or
      // access token issued for this tenant could still be presented.
      expect(cache.set).toHaveBeenCalledWith(
        `bl_owner:${USER_ID}`,
        true,
        REFRESH_TTL_MS,
      );
      expect(cache.__store.get(`bl_owner:${USER_ID}`)).toBe(true);
    });

    it('clears the flag when the tenant is restored', async () => {
      await service.suspendTenant(USER_ID);
      await service.restoreTenant(USER_ID);

      expect(cache.del).toHaveBeenCalledWith(`bl_owner:${USER_ID}`);
      expect(cache.__store.has(`bl_owner:${USER_ID}`)).toBe(false);
    });

    it('fails the admin update when the suspension flag cannot be written', async () => {
      cache.set.mockRejectedValueOnce(new Error('Connection is closed.'));

      await expect(service.suspendTenant(USER_ID)).rejects.toThrow(
        ServiceUnavailableException,
      );
      expect(cache.__store.has(`bl_owner:${USER_ID}`)).toBe(false);
    });
  });

  describe('extractSessionId', () => {
    it('reads the session id from a refresh token', async () => {
      const { refreshToken } = await service.generateTokens(
        makeUser(),
        'session-device-a',
      );

      expect(service.extractSessionId(refreshToken)).toBe('session-device-a');
    });

    it('returns null for garbage', () => {
      expect(service.extractSessionId('not-a-token')).toBeNull();
    });

    it('returns null when the token carries no session id', () => {
      const withoutJti = jwtService.sign(
        { userId: USER_ID, ownerId: USER_ID, role: 'user' },
        { secret: REFRESH_SECRET, expiresIn: '7d' },
      );

      expect(service.extractSessionId(withoutJti)).toBeNull();
    });
  });

  describe('device claims', () => {
    it('names the session and the device on the access token', async () => {
      const { accessToken } = await service.generateTokens(
        makeUser(),
        'session-a',
        { deviceId: 'device-1' },
      );

      const payload: { sid?: string; did?: string } = jwtService.verify(
        accessToken,
        { secret: ACCESS_SECRET },
      );

      expect(payload.sid).toBe('session-a');
      expect(payload.did).toBe('device-1');
    });

    it('leaves did off when the client sent no device id (implicit device)', async () => {
      const { accessToken } = await service.generateTokens(
        makeUser(),
        'session-a',
      );

      const payload: { sid?: string; did?: string } = jwtService.verify(
        accessToken,
        { secret: ACCESS_SECRET },
      );

      // `sid` always names the session; an absent `did` means the device is
      // implicit and equals the session id.
      expect(payload.sid).toBe('session-a');
      expect(payload.did).toBeUndefined();
    });

    it('carries the device id on the refresh token and returns it on verify', async () => {
      const { refreshToken } = await service.generateTokens(
        makeUser(),
        'session-a',
        { deviceId: 'device-1' },
      );

      const decoded: unknown = jwtService.decode(refreshToken);
      expect((decoded as { did?: string }).did).toBe('device-1');
      await expect(service.verifyRefreshToken(refreshToken)).resolves.toEqual({
        userId: USER_ID,
        sessionId: 'session-a',
        deviceId: 'device-1',
      });
    });

    it('returns no device id for a legacy refresh token (implicit device)', async () => {
      const legacy = jwtService.sign(
        {
          userId: USER_ID,
          ownerId: USER_ID,
          role: 'user',
          jti: 'legacy-session',
        },
        { secret: REFRESH_SECRET, expiresIn: '7d' },
      );
      cache.__store.set(
        `refresh:${USER_ID}:legacy-session`,
        createHash('sha256').update(legacy).digest('hex'),
      );

      await expect(service.verifyRefreshToken(legacy)).resolves.toEqual({
        userId: USER_ID,
        sessionId: 'legacy-session',
        deviceId: undefined,
      });
    });

    it('hands the device identity to the session store', async () => {
      const device = {
        deviceId: 'device-1',
        deviceName: 'Chrome',
        userAgent: 'Mozilla/5.0',
      };

      const { refreshToken } = await service.generateTokens(
        makeUser(),
        'session-a',
        device,
      );

      expect(sessionService.register).toHaveBeenCalledWith(
        USER_ID,
        refreshToken,
        'session-a',
        device,
      );
    });
  });

  describe('invalidateSession', () => {
    it('deletes both fingerprints of one session and leaves siblings live', async () => {
      const deviceA = await service.generateTokens(makeUser());
      const deviceB = await service.generateTokens(makeUser());
      const sessionA = sessionIdOf(jwtService, deviceA.refreshToken);
      const sessionB = sessionIdOf(jwtService, deviceB.refreshToken);
      const previousKey = `refresh-prev:${USER_ID}:${sessionA}`;
      cache.__store.set(previousKey, 'previous');

      await service.invalidateSession(USER_ID, sessionA, 'an-access-token');

      expect(cache.__store.has(`refresh:${USER_ID}:${sessionA}`)).toBe(false);
      expect(cache.__store.has(previousKey)).toBe(false);
      await expect(
        service.verifyRefreshToken(deviceA.refreshToken),
      ).resolves.toBeNull();
      await expect(
        service.verifyRefreshToken(deviceB.refreshToken),
      ).resolves.toEqual({ userId: USER_ID, sessionId: sessionB });
    });

    it('blacklists the presented access token for the current session', async () => {
      await service.invalidateSession(
        USER_ID,
        'session-a',
        'an-access-token',
        true,
      );

      expect(cache.set).toHaveBeenCalledWith(
        'bl_access:an-access-token',
        true,
        DEFAULT_ACCESS_TTL_MS,
      );
    });

    it('never blacklists the access token when a sibling session is revoked', async () => {
      await service.invalidateSession(
        USER_ID,
        'session-b',
        'an-access-token',
        false,
      );

      // Revoking another device must not sign this browser out.
      expect(cache.set).not.toHaveBeenCalled();
      expect(cache.del).toHaveBeenCalledWith(`refresh:${USER_ID}:session-b`);
    });

    it('never writes the account-wide key, even without an access token', async () => {
      await service.invalidateSession(USER_ID, 'session-a', undefined, true);

      expect(cache.set).not.toHaveBeenCalled();
      expect(cache.__store.has(`bl_user:${USER_ID}`)).toBe(false);
      expect(cache.del).toHaveBeenCalledWith(`refresh:${USER_ID}:session-a`);
      expect(cache.del).toHaveBeenCalledWith(
        `refresh-prev:${USER_ID}:session-a`,
      );
    });

    it('fails the revoke when a fingerprint cannot be deleted', async () => {
      cache.del.mockRejectedValueOnce(new Error('Connection is closed.'));

      await expect(
        service.invalidateSession(USER_ID, 'session-a'),
      ).rejects.toThrow(ServiceUnavailableException);

      // The caller must learn the revoke failed rather than assume the session
      // is dead while its token still verifies.
      expect(cache.del).toHaveBeenCalled();
    });
  });

  describe('access-token blacklist TTL', () => {
    /** The service under a specific configured access-token lifetime. */
    function serviceWith(accessExpiresIn: string | undefined) {
      return new TokenService(
        cache as never,
        jwtService,
        configServiceMock(accessExpiresIn),
        sessionService as never,
      );
    }

    it('keeps a revoked access token blacklisted for the configured lifetime (1h)', async () => {
      await serviceWith('1h').invalidateTokens(USER_ID, 'an-access-token');

      // The entry must outlive the token it revokes: a fixed 15 minutes would
      // let a 1h token become valid again while it is still unexpired.
      expect(cache.set).toHaveBeenCalledWith(
        'bl_access:an-access-token',
        true,
        60 * 60 * 1000,
      );
    });

    it('keeps an account-wide cutoff for the configured lifetime (1h)', async () => {
      await serviceWith('1h').invalidateAllTokens(USER_ID);

      expect(cache.set).toHaveBeenCalledWith(
        `bl_user:${USER_ID}`,
        expect.any(Number),
        60 * 60 * 1000,
      );
    });

    it('derives a second configured lifetime (45m), not the 15m default', async () => {
      await serviceWith('45m').invalidateSession(
        USER_ID,
        'session-a',
        'an-access-token',
        true,
      );

      expect(cache.set).toHaveBeenCalledWith(
        'bl_access:an-access-token',
        true,
        45 * 60 * 1000,
      );
    });

    it('falls back to 15 minutes for an invalid configured lifetime', async () => {
      await serviceWith('soon').invalidateTokens(USER_ID, 'an-access-token');

      expect(cache.set).toHaveBeenCalledWith(
        'bl_access:an-access-token',
        true,
        DEFAULT_ACCESS_TTL_MS,
      );
    });

    it('falls back to 15 minutes when JWT_ACCESS_EXPIRES_IN is empty', async () => {
      await serviceWith('').invalidateTokens(USER_ID, 'an-access-token');

      expect(cache.set).toHaveBeenCalledWith(
        'bl_access:an-access-token',
        true,
        DEFAULT_ACCESS_TTL_MS,
      );
    });
  });

  describe('redis failures', () => {
    it('never issues a session whose refresh fingerprint was not stored', async () => {
      cache.set.mockRejectedValueOnce(new Error('Connection is closed.'));

      await expect(service.generateTokens(makeUser())).rejects.toThrow(
        ServiceUnavailableException,
      );

      // The write is attempted, it just never succeeds: a token nothing can
      // verify later would read as a silent login.
      expect(cache.set).toHaveBeenCalled();
    });

    it('never registers a session whose refresh fingerprint was not stored', async () => {
      cache.set.mockRejectedValueOnce(new Error('Connection is closed.'));

      await expect(service.generateTokens(makeUser())).rejects.toThrow(
        ServiceUnavailableException,
      );

      // The session store is written after the fingerprint, so a failed
      // fingerprint write must leave no session record claiming a live token.
      expect(sessionService.register).not.toHaveBeenCalled();
    });

    it('fails the rotation when the grace entry cannot be written', async () => {
      const login = await service.generateTokens(makeUser());
      const { sessionId } = (await service.verifyRefreshToken(
        login.refreshToken,
      )) as { userId: string; sessionId: string };
      const currentHash = cache.__store.get(
        `refresh:${USER_ID}:${sessionId}`,
      ) as string;
      cache.set.mockRejectedValueOnce(new Error('Connection is closed.'));

      await expect(
        service.generateTokens(makeUser(), sessionId),
      ).rejects.toThrow(ServiceUnavailableException);

      // The current fingerprint is untouched, so the old token still verifies
      // instead of reading as a theft on the caller's retry.
      expect(cache.__store.get(`refresh:${USER_ID}:${sessionId}`)).toBe(
        currentHash,
      );
      expect(sessionService.register).toHaveBeenCalledTimes(1);
      await expect(
        service.verifyRefreshToken(login.refreshToken),
      ).resolves.toEqual({ userId: USER_ID, sessionId });
    });

    it('never returns a user when the stored fingerprint cannot be read', async () => {
      const { refreshToken } = await service.generateTokens(makeUser());
      cache.get.mockRejectedValueOnce(new Error('Connection is closed.'));

      await expect(service.verifyRefreshToken(refreshToken)).rejects.toThrow(
        ServiceUnavailableException,
      );

      // Failing open here is an auth bypass: an unreadable fingerprint must
      // never verify as a match, so no session is handed out and the
      // reuse-detection revoke must not run off the back of a failed read.
      expect(cache.del).not.toHaveBeenCalled();
    });

    it('never falls back to the grace entry when it cannot be read', async () => {
      const forged = forgedToken(jwtService, 'ghost-user', 'ghost-session');
      cache.get.mockRejectedValueOnce(new Error('Connection is closed.'));

      await expect(service.verifyRefreshToken(forged)).rejects.toThrow(
        ServiceUnavailableException,
      );

      // The current fingerprint missed (nothing stored) and the grace read
      // failed: without a readable grace entry the token cannot be told apart
      // from a theft, so nothing is revoked off the back of the failed read.
      expect(cache.del).not.toHaveBeenCalled();
      expect(sessionService.revokeSession).not.toHaveBeenCalled();
    });

    it('surfaces a failed reuse-detection revoke instead of hiding it', async () => {
      const login = await service.generateTokens(makeUser());
      const { sessionId } = (await service.verifyRefreshToken(
        login.refreshToken,
      )) as { userId: string; sessionId: string };
      await service.generateTokens(makeUser(), sessionId);
      cache.__store.delete(`refresh-prev:${USER_ID}:${sessionId}`);
      cache.del.mockRejectedValueOnce(new Error('Connection is closed.'));

      await expect(
        service.verifyRefreshToken(login.refreshToken),
      ).rejects.toThrow(ServiceUnavailableException);

      // The stale session survives, so the caller must learn that the attempt
      // failed rather than being handed a quiet invalid-token verdict.
      expect(cache.__store.has(`refresh:${USER_ID}:${sessionId}`)).toBe(true);
    });

    it('never leaks the raw driver error to the caller', async () => {
      cache.set.mockRejectedValueOnce(
        new Error('READONLY You cannot write against a readonly replica'),
      );

      let thrown: unknown;
      try {
        await service.generateTokens(makeUser());
      } catch (error: unknown) {
        thrown = error;
      }

      expect(thrown).toBeInstanceOf(ServiceUnavailableException);
      const failure = thrown as ServiceUnavailableException;
      expect(failure.getStatus()).toBe(503);
      expect(failure.message).toBe('auth.redis_unavailable');
      expect(failure.message).not.toContain('READONLY');
    });

    it('never writes the token, its fingerprint or the phone to the log', async () => {
      const { refreshToken } = await service.generateTokens(makeUser());
      const sessionId = sessionIdOf(jwtService, refreshToken);
      const fingerprint = cache.__store.get(
        `refresh:${USER_ID}:${sessionId}`,
      ) as string;
      cache.get.mockRejectedValueOnce(new Error('Connection is closed.'));

      await expect(service.verifyRefreshToken(refreshToken)).rejects.toThrow(
        ServiceUnavailableException,
      );

      const logged = loggedText(error);
      // Guards the negative assertions below: a guard that logged nothing at all
      // would pass all three while leaving the outage undebuggable.
      expect(logged).toContain('token.service');
      expect(logged).not.toContain(refreshToken);
      expect(logged).not.toContain(fingerprint);
      expect(logged).not.toContain('09123456789');
    });

    it('never applies a half logout when the blacklist cannot be written', async () => {
      cache.set.mockRejectedValueOnce(new Error('Connection is closed.'));

      await expect(
        service.invalidateTokens(USER_ID, 'an-access-token', 'session-a'),
      ).rejects.toThrow(ServiceUnavailableException);

      // Dropping the refresh session after a failed blacklist write would still
      // leave the access token usable, so nothing may be deleted at all.
      expect(cache.set).toHaveBeenCalledWith(
        'bl_access:an-access-token',
        true,
        DEFAULT_ACCESS_TTL_MS,
      );
      expect(cache.del).not.toHaveBeenCalled();
    });

    it('fails the logout when the refresh session cannot be deleted', async () => {
      cache.del.mockRejectedValueOnce(new Error('Connection is closed.'));

      await expect(
        service.invalidateTokens(USER_ID, 'an-access-token', 'session-a'),
      ).rejects.toThrow(ServiceUnavailableException);

      // The blacklist landed, but the caller is told the logout failed because
      // the refresh token is still usable.
      expect(cache.set).toHaveBeenCalled();
    });

    it('blacklists by user when no access token is supplied', async () => {
      await service.invalidateTokens(USER_ID);

      expect(cache.set).toHaveBeenCalledWith(
        `bl_user:${USER_ID}`,
        expect.any(Number),
        DEFAULT_ACCESS_TTL_MS,
      );
      // No session id, no access token: a plain logout must not touch any
      // refresh session, or it would sign out every device by accident.
      expect(cache.del).not.toHaveBeenCalled();
    });
  });
});
