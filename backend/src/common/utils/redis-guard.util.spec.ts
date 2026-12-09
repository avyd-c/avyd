import { Logger, ServiceUnavailableException } from '@nestjs/common';
import {
  __resetRedisGuardLogThrottle,
  guardRedis,
  REDIS_UNAVAILABLE_LOG_INTERVAL_MS,
} from './redis-guard.util';

const MESSAGE = 'auth.redis_unavailable';
const CONTEXT = 'token.service: cache.set refresh fingerprint';

/** What a log reader could see, flattened. `Logger` takes varargs. */
function loggedText(mock: jest.SpyInstance): string {
  const calls = mock.mock.calls as unknown as unknown[][];
  return calls.map((args) => args.map((a) => String(a)).join(' ')).join('\n');
}

function spyOnErrorLog() {
  return jest
    .spyOn(Logger.prototype, 'error')
    .mockImplementation(() => undefined);
}

function setup() {
  return { error: spyOnErrorLog() };
}

/** A driver-level failure, as ioredis surfaces one when the link drops. */
function redisDown(): Promise<never> {
  return Promise.reject(new Error('Connection is closed.'));
}

describe('guardRedis', () => {
  beforeEach(() => {
    __resetRedisGuardLogThrottle();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    __resetRedisGuardLogThrottle();
  });

  it('returns the resolved value unchanged', async () => {
    const { error } = setup();
    const value = { fingerprint: 'sha256-of-a-token' };

    const pending = guardRedis(() => Promise.resolve(value), MESSAGE, CONTEXT);

    await expect(pending).resolves.toBe(value);
    expect(error).not.toHaveBeenCalled();
  });

  it('raises a retryable 503 carrying the i18n key', async () => {
    const { error } = setup();

    const pending = guardRedis(redisDown, MESSAGE, CONTEXT);

    await expect(pending).rejects.toThrow(ServiceUnavailableException);
    await expect(pending).rejects.toThrow(MESSAGE);
    expect(error).toHaveBeenCalledTimes(1);
  });

  it('never leaks the raw driver error to the caller', async () => {
    setup();
    let thrown: unknown;
    try {
      await guardRedis(
        () => Promise.reject(new Error('READONLY replica')),
        MESSAGE,
        CONTEXT,
      );
    } catch (error: unknown) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(ServiceUnavailableException);
    const failure = thrown as ServiceUnavailableException;
    expect(failure.getStatus()).toBe(503);
    expect(failure.message).toBe(MESSAGE);
    expect(failure.message).not.toContain('READONLY');
  });

  it('names the failed operation and the driver error in the log line', async () => {
    const { error } = setup();

    await guardRedis(redisDown, MESSAGE, CONTEXT).catch(() => undefined);

    const logged = loggedText(error);
    expect(logged).toContain(CONTEXT);
    expect(logged).toContain('Connection is closed.');
  });

  it('logs an outage once per interval instead of flooding the log', async () => {
    const { error } = setup();

    for (let attempt = 0; attempt < 5; attempt += 1) {
      await guardRedis(redisDown, MESSAGE, CONTEXT).catch(() => undefined);
    }

    expect(error).toHaveBeenCalledTimes(1);
  });

  it('logs the next outage once the interval has elapsed', async () => {
    const { error } = setup();
    const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);

    await guardRedis(redisDown, MESSAGE, CONTEXT).catch(() => undefined);
    expect(error).toHaveBeenCalledTimes(1);

    // Still inside the window: the caller still gets a 503, only the log is muted.
    now.mockReturnValue(1_000_000 + REDIS_UNAVAILABLE_LOG_INTERVAL_MS - 1);
    await guardRedis(redisDown, MESSAGE, CONTEXT).catch(() => undefined);
    expect(error).toHaveBeenCalledTimes(1);

    now.mockReturnValue(1_000_000 + REDIS_UNAVAILABLE_LOG_INTERVAL_MS);
    await guardRedis(redisDown, MESSAGE, CONTEXT).catch(() => undefined);
    expect(error).toHaveBeenCalledTimes(2);
  });
});
