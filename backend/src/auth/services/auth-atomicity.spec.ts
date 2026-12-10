import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { __resetRedisGuardLogThrottle } from 'src/common/utils/redis-guard.util';
import { atomicCacheMock } from './atomic-cache.mock';
import { SessionService } from './session.service';
import { TokenService } from './token.service';

const USER_ID = '3f1a2b3c-4d5e-4f60-8a9b-0c1d2e3f4a5b';

function config() {
  return {
    get: jest.fn((key: string) =>
      key === 'JWT_ACCESS_SECRET'
        ? 'access-secret'
        : key === 'JWT_REFRESH_SECRET'
          ? 'refresh-secret'
          : '15m',
    ),
  } as unknown as ConfigService;
}

function setup() {
  const { cache, values } = atomicCacheMock();
  const i18n = { t: jest.fn((key: string) => key) };
  const session = new SessionService(cache as never, i18n as never);
  const tokens = new TokenService(
    cache as never,
    new JwtService({}),
    config(),
    session,
  );
  return { cache, values, session, tokens };
}

describe('auth atomic scenarios', () => {
  beforeEach(() => __resetRedisGuardLogThrottle());

  it('leaves no live refresh token after two concurrent logins and logout-all', async () => {
    const { values, session, tokens } = setup();
    const subject = {
      id: USER_ID,
      ownerId: USER_ID,
      role: 'user' as const,
    };

    const [deviceA, deviceB] = await Promise.all([
      tokens.generateTokens(subject),
      tokens.generateTokens(subject),
    ]);

    await expect(session.listForUser(USER_ID)).resolves.toHaveLength(2);
    await expect(tokens.revokeAllSessions(USER_ID)).resolves.toBe(2);
    await expect(
      tokens.verifyRefreshToken(deviceA.refreshToken),
    ).resolves.toBeNull();
    await expect(
      tokens.verifyRefreshToken(deviceB.refreshToken),
    ).resolves.toBeNull();
    expect(values.has(`refresh:${USER_ID}:${deviceA.refreshToken}`)).toBe(
      false,
    );
  });
});
