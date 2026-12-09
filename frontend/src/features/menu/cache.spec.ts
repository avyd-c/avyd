import { describe, it, expect } from "vitest";
import {
  MENU_CACHE_MAX_AGE_MS,
  cacheLangOf,
  isCacheEntryFresh,
  menuCacheKey,
  normalizeCacheLang,
  pruneMenuCache,
  selectCachedMenu,
  writeMenuCache,
  type CachedMenuEntry,
  type CacheableMenu,
  type PublicMenuCache,
} from "./cache";

/**
 * The offline fallback stands or falls on these semantics: a wrong key loses a
 * cached menu, a wrong freshness check serves a month-old price list, and a
 * mutating write corrupts the persisted slice. Pure helpers, no DOM — see
 * `CONVENTIONS-frontend.md`.
 */

const NOW = 1_700_000_000_000;

const menu = (over: Partial<CacheableMenu> = {}): CacheableMenu => ({
  slug: "cafe-nader",
  lang: "fa",
  defaultLanguage: "fa",
  ...over,
});

const entry = (
  over: Partial<CachedMenuEntry<CacheableMenu>> = {}
): CachedMenuEntry<CacheableMenu> => ({
  menu: menu(),
  fetchedAt: NOW,
  lang: "fa",
  ...over,
});

describe("menuCacheKey", () => {
  it("keys by slug and language", () => {
    expect(menuCacheKey("cafe-nader", "fa")).toBe("cafe-nader:fa");
    expect(menuCacheKey("cafe-nader", "en")).toBe("cafe-nader:en");
  });

  it("falls back to the default language when none is given", () => {
    expect(menuCacheKey("cafe-nader")).toBe("cafe-nader:fa");
    expect(menuCacheKey("cafe-nader", "  ")).toBe("cafe-nader:fa");
  });

  it("normalises language case and surrounding whitespace", () => {
    expect(menuCacheKey("cafe-nader", " EN ")).toBe("cafe-nader:en");
    expect(menuCacheKey("  cafe-nader ", "fa")).toBe("cafe-nader:fa");
  });
});

describe("normalizeCacheLang / cacheLangOf", () => {
  it("defaults a missing language to Persian", () => {
    expect(normalizeCacheLang(undefined)).toBe("fa");
    expect(cacheLangOf({ slug: "s" })).toBe("fa");
  });

  it("prefers the served language over the default language", () => {
    expect(cacheLangOf(menu({ lang: "en", defaultLanguage: "fa" }))).toBe("en");
    expect(cacheLangOf(menu({ lang: undefined, defaultLanguage: "ar" }))).toBe(
      "ar"
    );
  });
});

describe("isCacheEntryFresh", () => {
  it("is fresh inside the horizon and stale past it", () => {
    expect(isCacheEntryFresh(entry(), NOW, 1000)).toBe(true);
    expect(
      isCacheEntryFresh(entry({ fetchedAt: NOW - 1001 }), NOW, 1000)
    ).toBe(false);
  });

  it("treats the exact boundary as fresh", () => {
    expect(isCacheEntryFresh(entry({ fetchedAt: NOW - 1000 }), NOW, 1000)).toBe(
      true
    );
  });

  it("defaults to the 30-day horizon", () => {
    expect(MENU_CACHE_MAX_AGE_MS).toBe(30 * 24 * 60 * 60 * 1000);
    expect(
      isCacheEntryFresh(entry({ fetchedAt: NOW - MENU_CACHE_MAX_AGE_MS }), NOW)
    ).toBe(true);
    expect(
      isCacheEntryFresh(
        entry({ fetchedAt: NOW - MENU_CACHE_MAX_AGE_MS - 1 }),
        NOW
      )
    ).toBe(false);
  });
});

describe("selectCachedMenu", () => {
  it("returns the exact slug:lang entry first", () => {
    const cache: PublicMenuCache<CacheableMenu> = {
      "cafe-nader:fa": entry({ lang: "fa" }),
      "cafe-nader:en": entry({
        lang: "en",
        menu: menu({ lang: "en" }),
        fetchedAt: NOW + 1,
      }),
    };
    expect(selectCachedMenu(cache, "cafe-nader", "en")?.lang).toBe("en");
  });

  it("falls back to the newest same-slug entry in any language", () => {
    const cache: PublicMenuCache<CacheableMenu> = {
      "cafe-nader:fa": entry({ fetchedAt: NOW - 10 }),
      "cafe-nader:en": entry({
        lang: "en",
        menu: menu({ lang: "en" }),
        fetchedAt: NOW,
      }),
      "other:fa": entry({ menu: menu({ slug: "other" }) }),
    };
    expect(selectCachedMenu(cache, "cafe-nader", "tr")?.lang).toBe("en");
  });

  it("returns null when nothing was cached for the slug", () => {
    expect(selectCachedMenu({}, "cafe-nader", "fa")).toBeNull();
    expect(
      selectCachedMenu(
        { "other:fa": entry({ menu: menu({ slug: "other" }) }) },
        "cafe-nader",
        "fa"
      )
    ).toBeNull();
  });

  it("still returns a stale entry — staleness is the caller's decision", () => {
    const cache: PublicMenuCache<CacheableMenu> = {
      "cafe-nader:fa": entry({ fetchedAt: NOW - MENU_CACHE_MAX_AGE_MS - 1 }),
    };
    expect(selectCachedMenu(cache, "cafe-nader", "fa")).not.toBeNull();
  });
});

describe("writeMenuCache / pruneMenuCache", () => {
  it("stores the menu under its slug:lang key", () => {
    const next = writeMenuCache({}, menu({ lang: "en" }), NOW);
    expect(Object.keys(next)).toEqual(["cafe-nader:en"]);
    expect(next["cafe-nader:en"]).toMatchObject({ fetchedAt: NOW, lang: "en" });
  });

  it("does not mutate the input map", () => {
    const cache: PublicMenuCache<CacheableMenu> = {};
    writeMenuCache(cache, menu(), NOW);
    expect(cache).toEqual({});
  });

  it("drops entries older than the horizon", () => {
    const cache: PublicMenuCache<CacheableMenu> = {
      "old:fa": entry({
        menu: menu({ slug: "old" }),
        fetchedAt: NOW - MENU_CACHE_MAX_AGE_MS - 1,
      }),
      "cafe-nader:fa": entry(),
    };
    const next = pruneMenuCache(cache, NOW);
    expect(Object.keys(next)).toEqual(["cafe-nader:fa"]);
  });

  it("caps the map at the newest entries", () => {
    const cache: PublicMenuCache<CacheableMenu> = {};
    for (let i = 0; i < 25; i += 1) {
      cache[`menu-${i}:fa`] = entry({
        menu: menu({ slug: `menu-${i}` }),
        fetchedAt: NOW - i,
      });
    }
    const next = pruneMenuCache(cache, NOW);
    expect(Object.keys(next)).toHaveLength(20);
    expect(next["menu-0:fa"]).toBeDefined();
    expect(next["menu-24:fa"]).toBeUndefined();
  });
});
