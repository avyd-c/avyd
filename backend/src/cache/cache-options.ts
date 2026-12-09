import { ConfigService } from '@nestjs/config';
import { createKeyv } from '@keyv/redis';

/**
 * Redis-backed store for the global `CACHE_MANAGER`.
 *
 * `@nestjs/cache-manager` v3 only reads `options.stores` (one `Keyv` instance
 * per entry) and silently ignores the v2-style `store` factory, so a `store`
 * key here would read as configured while every `otp:*`/`refresh:*` lookup
 * falls back to in-memory — and every restart would wipe OTPs and refresh
 * fingerprints. Kept in this file, rather than inline in `AppModule`, so the
 * shape (`stores`, never `store`) stays unit-testable without booting the
 * module.
 */
export function buildCacheOptions(configService: ConfigService) {
  const host = configService.get<string>('REDIS_HOST') ?? 'localhost';
  const port = configService.get<string>('REDIS_PORT') ?? '6379';
  return {
    stores: [createKeyv(`redis://${host}:${port}`)],
  };
}
