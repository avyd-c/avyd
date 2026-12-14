import { describe, expect, it } from "vitest";
import {
  ORDER_REPLAY_LOCK_KEY,
  REPLAY_LOCK_TTL_MS,
  acquireReplayLock,
  parseReplayLock,
  releaseReplayLock,
  replayLockActive,
  replayLockHeldByOther,
} from "./replay-lock";

/**
 * The cross-tab replay lease (#291): two dashboard tabs share one queue and
 * must never flush it at the same time.
 */

function fakeStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
  };
}

const NOW = Date.parse("2026-06-01T12:00:00.000Z");
const stored = (storage: ReturnType<typeof fakeStorage>) =>
  parseReplayLock(storage.getItem(ORDER_REPLAY_LOCK_KEY));

describe("parseReplayLock", () => {
  it("reads a stored lease and rejects everything else", () => {
    expect(
      parseReplayLock(JSON.stringify({ owner: "tab-1", expiresAt: NOW }))
    ).toEqual({ owner: "tab-1", expiresAt: NOW });

    expect(parseReplayLock(null)).toBeNull();
    expect(parseReplayLock("")).toBeNull();
    expect(parseReplayLock("{not json")).toBeNull();
    expect(parseReplayLock(JSON.stringify([]))).toBeNull();
    expect(parseReplayLock(JSON.stringify({ owner: "", expiresAt: NOW }))).toBeNull();
    expect(parseReplayLock(JSON.stringify({ owner: "tab-1" }))).toBeNull();
    expect(
      parseReplayLock(JSON.stringify({ owner: "tab-1", expiresAt: "soon" }))
    ).toBeNull();
  });
});

describe("replayLockActive / replayLockHeldByOther", () => {
  it("treats an expired lease as free", () => {
    const lock = { owner: "tab-1", expiresAt: NOW };
    expect(replayLockActive(lock, NOW - 1)).toBe(true);
    expect(replayLockActive(lock, NOW)).toBe(false);
    expect(replayLockHeldByOther(lock, "tab-2", NOW)).toBe(false);
  });

  it("never counts the owner's own lease as someone else's", () => {
    const lock = { owner: "tab-1", expiresAt: NOW + 1000 };
    expect(replayLockHeldByOther(lock, "tab-1", NOW)).toBe(false);
    expect(replayLockHeldByOther(lock, "tab-2", NOW)).toBe(true);
  });
});

describe("acquireReplayLock / releaseReplayLock", () => {
  it("acquires a free lease with the configured expiry", () => {
    const storage = fakeStorage();
    expect(acquireReplayLock(storage, "tab-1", NOW)).toBe(true);
    expect(stored(storage)).toEqual({
      owner: "tab-1",
      expiresAt: NOW + REPLAY_LOCK_TTL_MS,
    });
  });

  it("renews its own lease", () => {
    const storage = fakeStorage();
    acquireReplayLock(storage, "tab-1", NOW);
    expect(acquireReplayLock(storage, "tab-1", NOW + 10_000)).toBe(true);
    expect(stored(storage)?.expiresAt).toBe(NOW + 10_000 + REPLAY_LOCK_TTL_MS);
  });

  it("refuses a live lease owned by another tab", () => {
    const storage = fakeStorage();
    acquireReplayLock(storage, "tab-1", NOW);
    expect(acquireReplayLock(storage, "tab-2", NOW + 1)).toBe(false);
    expect(stored(storage)?.owner).toBe("tab-1");
  });

  it("takes over an expired lease", () => {
    const storage = fakeStorage();
    acquireReplayLock(storage, "tab-1", NOW);
    expect(
      acquireReplayLock(storage, "tab-2", NOW + REPLAY_LOCK_TTL_MS)
    ).toBe(true);
    expect(stored(storage)?.owner).toBe("tab-2");
  });

  it("releases only its own lease", () => {
    const storage = fakeStorage();
    acquireReplayLock(storage, "tab-1", NOW);

    expect(releaseReplayLock(storage, "tab-2")).toBe(false);
    expect(stored(storage)?.owner).toBe("tab-1");

    expect(releaseReplayLock(storage, "tab-1")).toBe(true);
    expect(stored(storage)).toBeNull();
  });

  it("ignores a malformed stored lease instead of blocking forever", () => {
    const storage = fakeStorage({ [ORDER_REPLAY_LOCK_KEY]: "{broken" });
    expect(acquireReplayLock(storage, "tab-1", NOW)).toBe(true);
  });

  it("fails safely without storage or with a blocked one", () => {
    expect(acquireReplayLock(undefined, "tab-1", NOW)).toBe(false);
    expect(releaseReplayLock(undefined, "tab-1")).toBe(false);

    const blocked = {
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {
        throw new Error("SecurityError");
      },
      removeItem: () => {
        throw new Error("SecurityError");
      },
    };
    expect(acquireReplayLock(blocked, "tab-1", NOW)).toBe(false);
    expect(releaseReplayLock(blocked, "tab-1")).toBe(false);
  });

  it("refuses an empty owner", () => {
    expect(acquireReplayLock(fakeStorage(), "  ", NOW)).toBe(false);
  });
});
