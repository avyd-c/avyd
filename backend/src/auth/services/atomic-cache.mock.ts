import {
  OTP_VERIFY_SCRIPT,
  SESSION_ADD_SCRIPT,
  SESSION_LIST_SCRIPT,
  SESSION_REMOVE_SCRIPT,
  SESSION_TAKE_SCRIPT,
} from './redis-script.util';

export interface AtomicCacheMockOptions {
  /**
   * Store values the way Keyv does in production:
   * `JSON.stringify({ value, expires })`. The OTP suite opts in because its Lua
   * script reads the raw Redis string with `GET`; a mock that kept the value
   * bare would hide a mismatch between the write (`cache.set`) and the atomic
   * consume (#93).
   */
  serialized?: boolean;
}

/**
 * In-memory stand-in for the global cache whose `stores[0]` exposes the same
 * Lua entry point as the Keyv/Redis client. The script bodies are mirrored here
 * so specs exercise the service call path (keys, args, verdicts), not a real
 * Redis server. A real Redis Lua run is a deployment-level scenario.
 */
export function atomicCacheMock(options: AtomicCacheMockOptions = {}) {
  const values = new Map<string, unknown>();
  const sets = new Map<string, Set<string>>();
  const scripts: string[] = [];

  /** The raw Redis string: exactly what `GET` returns inside a Lua script. */
  const rawValue = (key: string): string | null => {
    const value = values.get(key);
    // Redis only ever returns a bulk string or nil; a non-string entry models
    // an already-deserialised Keyv read and has no raw form.
    return typeof value === 'string' ? value : null;
  };

  /**
   * Mirrors the envelope unwrap inside `OTP_VERIFY_SCRIPT`: a Keyv value is
   * `{"value":...,"expires":...}` and every other string is used as-is.
   */
  const plainValue = (key: string): string | null => {
    const stored = rawValue(key);
    if (stored === null) return null;
    try {
      const decoded: unknown = JSON.parse(stored);
      if (decoded && typeof decoded === 'object' && 'value' in decoded) {
        const value = decoded.value;
        if (typeof value === 'string' || typeof value === 'number') {
          return String(value);
        }
      }
    } catch {
      // Bare digits are not JSON: the value is already plain.
    }
    return stored;
  };

  /** Keyv's read path: deserialize the envelope and return its `value`. */
  const get = jest.fn((key: string) => {
    const stored = values.get(key);
    if (stored === undefined) return Promise.resolve(undefined);
    if (typeof stored !== 'string') return Promise.resolve(stored);
    try {
      const decoded: unknown = JSON.parse(stored);
      if (decoded && typeof decoded === 'object' && 'value' in decoded) {
        return Promise.resolve(decoded.value);
      }
      return Promise.resolve(decoded);
    } catch {
      return Promise.resolve(stored);
    }
  });
  const set = jest.fn((key: string, value: unknown, ttl?: number) => {
    values.set(
      key,
      options.serialized
        ? JSON.stringify({
            value,
            expires: ttl === undefined ? null : Date.now() + ttl,
          })
        : value,
    );
    return Promise.resolve();
  });
  const del = jest.fn((key: string) => {
    values.delete(key);
    sets.delete(key);
    return Promise.resolve();
  });
  /**
   * The mirror follows the script it is handed: only a script that actually
   * unwraps the Keyv envelope (it calls `cjson.decode`) may see the decoded
   * value. A script that compares the raw `GET` result must fail against a
   * serialized store, which is the #93 regression itself.
   */
  const unwrapsEnvelope = (script: string) => script.includes('cjson.decode');

  const evalFn = jest.fn(
    (script: string, evalOptions: { keys: string[]; arguments: string[] }) => {
      scripts.push(script);
      const key = evalOptions.keys[0];
      const arg = evalOptions.arguments[0];
      if (script === OTP_VERIFY_SCRIPT) {
        const codeKey = evalOptions.keys[0];
        const attemptsKey = evalOptions.keys[1];
        const expected = evalOptions.arguments[0];
        // A raw GET returns the whole Keyv envelope; only the decoding script
        // reaches the bare value. Keep both reads in step with the script.
        const decode = unwrapsEnvelope(script);
        const stored = decode ? plainValue(codeKey) : rawValue(codeKey);
        if (stored === null) return Promise.resolve(-1);
        const attemptsRaw = decode
          ? plainValue(attemptsKey)
          : rawValue(attemptsKey);
        const parsed = Number(attemptsRaw ?? '0');
        const attempts = Number.isFinite(parsed) ? parsed : 5;
        if (attempts >= 5) {
          values.delete(codeKey);
          values.delete(attemptsKey);
          return Promise.resolve(-2);
        }
        if (stored !== expected) {
          const after = attempts + 1;
          if (after >= 5) {
            values.delete(codeKey);
            values.delete(attemptsKey);
          } else {
            values.set(attemptsKey, String(after));
          }
          return Promise.resolve(0);
        }
        values.delete(codeKey);
        values.delete(attemptsKey);
        return Promise.resolve(1);
      }
      if (script === SESSION_ADD_SCRIPT) {
        const members = sets.get(key) ?? new Set<string>();
        members.add(arg);
        sets.set(key, members);
        return Promise.resolve(1);
      }
      if (script === SESSION_REMOVE_SCRIPT) {
        sets.get(key)?.delete(arg);
        return Promise.resolve(1);
      }
      if (script === SESSION_LIST_SCRIPT) {
        return Promise.resolve([...(sets.get(key) ?? [])]);
      }
      if (script === SESSION_TAKE_SCRIPT) {
        const ids = [...(sets.get(key) ?? [])];
        sets.delete(key);
        return Promise.resolve(ids);
      }
      return Promise.reject(new Error('unexpected Lua script'));
    },
  );

  const cache = {
    get,
    set,
    del,
    eval: evalFn,
    stores: [{ opts: { store: { client: { eval: evalFn } } } }],
  };
  return { cache, values, sets, scripts };
}
