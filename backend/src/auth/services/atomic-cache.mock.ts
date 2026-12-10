import {
  OTP_VERIFY_SCRIPT,
  SESSION_ADD_SCRIPT,
  SESSION_LIST_SCRIPT,
  SESSION_REMOVE_SCRIPT,
  SESSION_TAKE_SCRIPT,
} from './redis-script.util';

/**
 * In-memory stand-in for the global cache whose `stores[0]` exposes the same
 * Lua entry point as the Keyv/Redis client. The script bodies are mirrored here
 * so specs exercise the service call path (keys, args, verdicts), not a real
 * Redis server. A real Redis Lua run is a deployment-level scenario.
 */
export function atomicCacheMock() {
  const values = new Map<string, unknown>();
  const sets = new Map<string, Set<string>>();
  const scripts: string[] = [];

  const get = jest.fn((key: string) =>
    Promise.resolve(values.has(key) ? values.get(key) : null),
  );
  const set = jest.fn((key: string, value: unknown) => {
    values.set(key, value);
    return Promise.resolve();
  });
  const del = jest.fn((key: string) => {
    values.delete(key);
    sets.delete(key);
    return Promise.resolve();
  });
  const evalFn = jest.fn(
    (script: string, options: { keys: string[]; arguments: string[] }) => {
      scripts.push(script);
      const key = options.keys[0];
      const arg = options.arguments[0];
      if (script === OTP_VERIFY_SCRIPT) {
        const codeKey = options.keys[0];
        const attemptsKey = options.keys[1];
        const expected = options.arguments[0];
        const stored = values.get(codeKey);
        if (typeof stored !== 'string') return Promise.resolve(-1);
        const raw = values.get(attemptsKey);
        const parsed = Number(raw);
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
