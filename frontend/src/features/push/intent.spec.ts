import { afterEach, describe, expect, it, vi } from "vitest";
import {
  PUSH_INTENT_STORAGE_KEY,
  parsePushIntent,
  readPushIntent,
  writePushIntent,
} from "./intent";

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Minimal in-memory Storage; node has no localStorage. */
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

describe("parsePushIntent", () => {
  it("turns push off only for an explicit disabled", () => {
    expect(parsePushIntent("disabled")).toBe("disabled");
  });

  it.each([null, undefined, "", "enabled", "garbage"])(
    "keeps push enabled for %s",
    (raw) => {
      expect(parsePushIntent(raw)).toBe("enabled");
    }
  );
});

describe("readPushIntent / writePushIntent", () => {
  it("defaults to enabled when nothing was stored", () => {
    vi.stubGlobal("window", { localStorage: fakeStorage() });
    expect(readPushIntent()).toBe("enabled");
  });

  it("round-trips the explicit choice", () => {
    const storage = fakeStorage();
    vi.stubGlobal("window", { localStorage: storage });

    writePushIntent("disabled");
    expect(readPushIntent()).toBe("disabled");
    expect(storage.getItem(PUSH_INTENT_STORAGE_KEY)).toBe("disabled");

    writePushIntent("enabled");
    expect(readPushIntent()).toBe("enabled");
  });

  it("reads a stored disabled value", () => {
    vi.stubGlobal("window", {
      localStorage: fakeStorage({ [PUSH_INTENT_STORAGE_KEY]: "disabled" }),
    });
    expect(readPushIntent()).toBe("disabled");
  });

  it("falls back to enabled when storage is blocked", () => {
    vi.stubGlobal("window", {
      get localStorage(): Storage {
        throw new Error("blocked");
      },
    });

    expect(readPushIntent()).toBe("enabled");
    expect(() => writePushIntent("disabled")).not.toThrow();
  });

  it("survives a storage whose methods throw", () => {
    vi.stubGlobal("window", {
      localStorage: {
        getItem: () => {
          throw new Error("blocked");
        },
        setItem: () => {
          throw new Error("blocked");
        },
      },
    });

    expect(readPushIntent()).toBe("enabled");
    expect(() => writePushIntent("disabled")).not.toThrow();
  });
});
