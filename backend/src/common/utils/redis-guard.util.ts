import { Logger, ServiceUnavailableException } from '@nestjs/common';

/**
 * A Redis outage is one event, not one per request, so the underlying failure
 * is logged at most once per this interval.
 */
export const REDIS_UNAVAILABLE_LOG_INTERVAL_MS = 60_000;

const logger = new Logger('RedisGuard');

/**
 * Module-level throttle state: deliberately one timestamp for the whole
 * process, because a down Redis is a single outage no matter how many call
 * sites trip over it.
 */
let lastLoggedAt = 0;

/**
 * A Redis/cache failure, surfaced to the client as a retryable 503.
 *
 * Named so a caller can narrow on "this was Redis" without pattern-matching
 * driver messages. It is the exact type `guardRedis` throws, and it stays a
 * `ServiceUnavailableException`, so existing 503 handling keeps working.
 */
export class RedisUnavailableException extends ServiceUnavailableException {}

/**
 * Runs a Redis-backed cache operation and converts any failure into a retryable
 * `503` instead of letting a raw driver error escape into the global filter.
 *
 * A resolved value is always passed through untouched: this util never
 * swallows a success. On failure the driver error is logged (throttled) and a
 * fresh `RedisUnavailableException` carrying `message` is thrown, so no
 * internal Redis or JS error text ever reaches the client.
 *
 * Deliberately DI-free: `message` is an i18n key the global filter renders in
 * the request language, so this stays a pure function.
 *
 * @param operation the cache call to run
 * @param message the i18n key the 503 carries (e.g. `auth.redis_unavailable`)
 * @param context short, non-sensitive label naming the failed operation, used
 *   only in the log line (e.g. `token.service: cache.set refresh fingerprint`)
 */
export async function guardRedis<T>(
  operation: () => Promise<T>,
  message: string,
  context?: string,
): Promise<T> {
  try {
    return await operation();
  } catch (error: unknown) {
    const now = Date.now();
    if (now - lastLoggedAt >= REDIS_UNAVAILABLE_LOG_INTERVAL_MS) {
      lastLoggedAt = now;
      const reason = error instanceof Error ? error.message : String(error);
      const where = context ?? 'a cache call';
      logger.error(`Redis unavailable during ${where}: ${reason}`);
    }
    throw new RedisUnavailableException(message);
  }
}

/** Test-only: clears the module-level log throttle. */
export function __resetRedisGuardLogThrottle(): void {
  lastLoggedAt = 0;
}
