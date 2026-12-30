import { describe, expect, it } from "vitest";
import {
  LAST_MENU_SLUG_KEY,
  normalizeMenuSlug,
  readLastMenuSlug,
  readLastMenuSlugFrom,
  resolveBackMenuSlug,
  storeLastMenuSlug,
  storeLastMenuSlugIn,
} from "./last-menu-store";

/**
 * Last visited public menu slug.
 *
 * The `/orders` back link needs a menu slug even when the history is empty.
 * Pure helpers only: storage is injected, no DOM.
 */

function memoryStorage(initial: Record<string, string> = {}) {
  const data = { ...initial };
  return {
    getItem: (key: string) => (key in data ? data[key] : null),
    setItem: (key: string, value: string) => {
      data[key] = value;
    },
    raw: () => data,
  };
}

describe("normalizeMenuSlug", () => {
  it("trims non-empty slugs and rejects blanks", () => {
    expect(normalizeMenuSlug("  cafe-avyd  ")).toBe("cafe-avyd");
    expect(normalizeMenuSlug("")).toBeNull();
    expect(normalizeMenuSlug("   ")).toBeNull();
    expect(normalizeMenuSlug(null)).toBeNull();
    expect(normalizeMenuSlug(undefined)).toBeNull();
  });
});

describe("last menu slug storage helpers", () => {
  it("stores under avyd:last-menu-slug and reads it back", () => {
    const storage = memoryStorage();
    storeLastMenuSlugIn(storage, " cafe-avyd ");
    expect(storage.raw()[LAST_MENU_SLUG_KEY]).toBe("cafe-avyd");
    expect(readLastMenuSlugFrom(storage)).toBe("cafe-avyd");
  });

  it("does not overwrite a stored slug with a blank one", () => {
    const storage = memoryStorage({ [LAST_MENU_SLUG_KEY]: "old-menu" });
    storeLastMenuSlugIn(storage, "   ");
    expect(readLastMenuSlugFrom(storage)).toBe("old-menu");
  });

  it("reads missing or blank values as null", () => {
    expect(readLastMenuSlugFrom(memoryStorage())).toBeNull();
    expect(
      readLastMenuSlugFrom(memoryStorage({ [LAST_MENU_SLUG_KEY]: "  " }))
    ).toBeNull();
  });

  it("swallows storage failures on read and write", () => {
    const blocked = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    expect(readLastMenuSlugFrom(blocked)).toBeNull();
    expect(() => storeLastMenuSlugIn(blocked, "cafe")).not.toThrow();
  });

  it("is a safe no-op without a window (SSR)", () => {
    expect(readLastMenuSlug()).toBeNull();
    expect(() => storeLastMenuSlug("cafe")).not.toThrow();
  });
});

describe("resolveBackMenuSlug", () => {
  it("prefers the last visited menu over order history", () => {
    const orders = [{ slug: "ordered" }, { slug: "older" }];
    expect(resolveBackMenuSlug(orders, " visited ")).toBe("visited");
  });

  it("uses the newest order slug when no menu was visited", () => {
    const orders = [
      { slug: "newest" },
      { slug: "older" },
    ];
    expect(resolveBackMenuSlug(orders, null)).toBe("newest");
    expect(resolveBackMenuSlug(orders, "   ")).toBe("newest");
  });

  it("uses the newest order with a non-empty slug", () => {
    const orders = [{ slug: "" }, { slug: "older" }];
    expect(resolveBackMenuSlug(orders, null)).toBe("older");
  });

  it("uses the last visited menu when history is empty or has no slug", () => {
    expect(resolveBackMenuSlug([], "visited")).toBe("visited");
    expect(resolveBackMenuSlug([{ slug: "" }], " visited ")).toBe("visited");
  });

  it("returns null when no menu slug is known at all", () => {
    expect(resolveBackMenuSlug([], null)).toBeNull();
    expect(resolveBackMenuSlug([{ slug: "  " }], "  ")).toBeNull();
  });
});
