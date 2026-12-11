import { ServiceUnavailableException } from '@nestjs/common';
import { AppService } from './app.service';

/**
 * The readiness probe owns two pieces of shared state — the Prisma pool and the
 * Redis-backed cache — so both are mocked here. A probe that only answers with
 * the greeting cannot tell a dead database from a healthy stack.
 */
function setup() {
  const cacheManager = {
    get: jest.fn().mockResolvedValue(1),
    set: jest.fn().mockResolvedValue(undefined),
    del: jest.fn().mockResolvedValue(undefined),
  };
  const prisma = { $queryRaw: jest.fn().mockResolvedValue([{ one: 1 }]) };
  const service = new AppService(cacheManager as never, prisma as never);
  return { service, cacheManager, prisma };
}

describe('AppService.readiness', () => {
  it('reports ready only after both dependencies answer', async () => {
    const { service, prisma, cacheManager } = setup();

    await expect(service.readiness()).resolves.toEqual({
      status: 'ok',
      database: 'up',
      cache: 'up',
    });
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
    expect(cacheManager.set).toHaveBeenCalledTimes(1);
    expect(cacheManager.get).toHaveBeenCalledTimes(1);
    expect(cacheManager.del).toHaveBeenCalledTimes(1);
  });

  it('returns 503 when PostgreSQL is down, without touching the cache', async () => {
    const { service, prisma, cacheManager } = setup();
    prisma.$queryRaw.mockRejectedValue(new Error('database is down'));

    await expect(service.readiness()).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(cacheManager.set).not.toHaveBeenCalled();
    expect(cacheManager.get).not.toHaveBeenCalled();
    expect(cacheManager.del).not.toHaveBeenCalled();
  });

  it('returns 503 when Redis rejects the write', async () => {
    const { service, cacheManager } = setup();
    cacheManager.set.mockRejectedValue(new Error('redis is down'));

    await expect(service.readiness()).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(cacheManager.get).not.toHaveBeenCalled();
    expect(cacheManager.del).not.toHaveBeenCalled();
  });

  it('returns 503 when the cache round-trip does not read the value back', async () => {
    const { service, cacheManager } = setup();
    cacheManager.get.mockResolvedValue(undefined);

    await expect(service.readiness()).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(cacheManager.del).not.toHaveBeenCalled();
  });

  it('does not hang when a dependency never answers', async () => {
    jest.useFakeTimers();
    try {
      const { service, prisma } = setup();
      prisma.$queryRaw.mockReturnValue(new Promise(() => undefined));

      const probe = service.readiness();
      jest.advanceTimersByTime(2000);
      await expect(probe).rejects.toBeInstanceOf(ServiceUnavailableException);
    } finally {
      jest.useRealTimers();
    }
  });
});
