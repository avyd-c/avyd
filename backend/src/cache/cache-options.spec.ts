import { createKeyv } from '@keyv/redis';
import { buildCacheOptions } from './cache-options';

// The factory must never open a Redis connection in unit tests: the mock
// stands in for the Keyv store. (`@keyv/redis` itself comes from package.json;
// this mock only keeps store construction side-effect free.)
jest.mock(
  '@keyv/redis',
  () => ({ createKeyv: jest.fn((url: string) => ({ url })) }),
  { virtual: true },
);

function config(host?: string, port?: string) {
  const values: Record<string, string | undefined> = {
    REDIS_HOST: host,
    REDIS_PORT: port,
  };
  return { get: jest.fn((key: string) => values[key]) } as never;
}

describe('buildCacheOptions', () => {
  it('points a single Keyv store at the configured Redis', () => {
    const options = buildCacheOptions(config('redis', '6380'));

    expect(createKeyv).toHaveBeenCalledWith('redis://redis:6380');
    expect(options.stores).toHaveLength(1);
  });

  it('never returns the legacy v2 `store` factory @nestjs/cache-manager ignores', () => {
    const options = buildCacheOptions(config('redis', '6379'));

    // `store: () => store` reads as configured but silently falls back to
    // in-memory: every restart would wipe OTPs and refresh fingerprints.
    expect(options).not.toHaveProperty('store');
    expect(options).toHaveProperty('stores');
  });

  it('falls back to localhost:6379 when Redis env is missing', () => {
    buildCacheOptions(config(undefined, undefined));

    expect(createKeyv).toHaveBeenCalledWith('redis://localhost:6379');
  });
});
