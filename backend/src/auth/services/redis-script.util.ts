import { Cache } from '@nestjs/cache-manager';
import { guardRedis } from 'src/common/utils/redis-guard.util';

/**
 * The global CACHE_MANAGER already owns one Keyv/Redis client (see
 * `src/cache/cache-options.ts`). Atomic auth operations reuse that exact
 * connection: opening a second client would double the pool and could point at
 * a different database, so the raw client is reached through the store Keyv
 * keeps inside `cache.stores`.
 */
interface AtomicRedisClient {
  eval(
    script: string,
    options: { keys: string[]; arguments: string[] },
  ): Promise<unknown>;
}

/** One-shot OTP consume: the code is read and deleted inside Redis. */
export const OTP_VERIFY_SCRIPT = `
-- The cache is Keyv on Redis, so every value written through cache.set is the
-- JSON envelope {"value":...,"expires":...} and a raw GET never returns the
-- bare code. Unwrap it; a plain string (the attempt counter written below, or
-- a value written straight to Redis) is used as-is.
local function plain(raw)
  if not raw then return nil end
  local decoded_ok, decoded = pcall(cjson.decode, raw)
  if decoded_ok and type(decoded) == 'table' and decoded.value ~= nil then
    return tostring(decoded.value)
  end
  return raw
end
local stored = plain(redis.call('GET', KEYS[1]))
if not stored then return -1 end
local attempts = tonumber(plain(redis.call('GET', KEYS[2])) or '0') or 5
if attempts >= 5 then
  redis.call('DEL', KEYS[1])
  redis.call('DEL', KEYS[2])
  return -2
end
if stored ~= ARGV[1] then
  local attempts_after = attempts + 1
  if attempts_after >= 5 then
    redis.call('DEL', KEYS[1])
    redis.call('DEL', KEYS[2])
  else
    redis.call('SET', KEYS[2], tostring(attempts_after), 'PX', ARGV[2])
  end
  return 0
end
-- The compare and the delete are one atomic script: of two concurrent
-- verifies only the first can still read the code and delete it.
redis.call('DEL', KEYS[1])
redis.call('DEL', KEYS[2])
return 1
`;

/** SADD + TTL in one round trip: two logins can never lose each other. */
export const SESSION_ADD_SCRIPT = `
redis.call('SADD', KEYS[1], ARGV[1])
redis.call('PEXPIRE', KEYS[1], ARGV[2])
return 1
`;

export const SESSION_REMOVE_SCRIPT = `
redis.call('SREM', KEYS[1], ARGV[1])
return 1
`;

export const SESSION_LIST_SCRIPT = `return redis.call('SMEMBERS', KEYS[1])`;

/** Snapshot and clear the index atomically, so revoke-all cannot miss a login. */
export const SESSION_TAKE_SCRIPT = `
local ids = redis.call('SMEMBERS', KEYS[1])
redis.call('DEL', KEYS[1])
return ids
`;

/**
 * Runs a Lua script on the cache's own Redis connection. A cache that is not
 * the configured Redis store fails closed as a 503: an OTP that cannot be
 * consumed atomically must never be accepted.
 */
export async function evalAtomic(
  cache: Cache,
  script: string,
  keys: string[],
  args: string[],
  message: string,
  context: string,
): Promise<unknown> {
  return await guardRedis(
    async () => {
      const store = cache.stores?.[0]?.opts?.store as
        | { client?: AtomicRedisClient }
        | undefined;
      const client = store?.client;
      if (!client || typeof client.eval !== 'function') {
        throw new Error('cache has no Redis client for atomic operations');
      }
      return await client.eval(script, { keys, arguments: args });
    },
    message,
    context,
  );
}
