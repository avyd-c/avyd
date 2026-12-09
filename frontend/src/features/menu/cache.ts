import { DEFAULT_MENU_LANGUAGE } from "./languages";

/**
 * Last-good cache for the public menu (issue #66: once-seen menu opens offline).
 *
 * The redux `menu` slice keeps one entry per visited `slug:lang` so a visitor
 * who loses the network still sees the last menu that rendered. The service
 * worker (`public/sw.js`) keeps the same 30-day horizon for the raw API
 * responses; this module is the pure half both the slice and the spec share.
 *
 * PURE BY DESIGN: no React, no Redux, no axios, no `window`. Every helper takes
 * its inputs as arguments and never mutates them, so `cache.spec.ts` can pin
 * the semantics without a DOM.
 */

/** Upper bound for a cached menu: 30 days, mirroring the service worker. */
export const MENU_CACHE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/** Upper bound for entries kept in the persisted slice: a visitor sees few menus. */
export const MENU_CACHE_MAX_ENTRIES = 20;

/** One cached render: the menu as the API answered, when, and in which language. */
export interface CachedMenuEntry<T = unknown> {
  menu: T;
  fetchedAt: number;
  lang: string;
}

/** The slice's cache: entries keyed by `menuCacheKey(slug, lang)`. */
export type PublicMenuCache<T = unknown> = Record<string, CachedMenuEntry<T>>;

/**
 * The fields a cache write reads off a menu. Structural (not `menuType`) on
 * purpose: this module stays dependency-free and `menuSlice` is assignable to it.
 */
export interface CacheableMenu {
  slug: string;
  lang?: string;
  defaultLanguage?: string;
}

/** The language a menu was served in — the cache key's second half. */
export function cacheLangOf(menu: CacheableMenu): string {
  const lang = menu.lang || menu.defaultLanguage || DEFAULT_MENU_LANGUAGE;
  return lang.trim().toLowerCase() || DEFAULT_MENU_LANGUAGE;
}

/** Normalise a language code the way the key builder does. */
export function normalizeCacheLang(lang: string | undefined): string {
  const code = (lang ?? "").trim().toLowerCase();
  return code || DEFAULT_MENU_LANGUAGE;
}

/** Cache key for one menu in one language: `${slug}:${lang}`. */
export function menuCacheKey(slug: string, lang?: string): string {
  return `${slug.trim()}:${normalizeCacheLang(lang)}`;
}

/**
 * Is this entry still within its horizon? `now` and `maxAgeMs` are parameters
 * (not `Date.now()` / the constant inline) so the spec can pin the boundary.
 */
export function isCacheEntryFresh(
  entry: CachedMenuEntry<unknown>,
  now: number = Date.now(),
  maxAgeMs: number = MENU_CACHE_MAX_AGE_MS
): boolean {
  return now - entry.fetchedAt <= maxAgeMs;
}

/**
 * Last-good lookup for one slug: the exact `slug:lang` entry first, otherwise
 * the newest entry cached for the same slug in any language, otherwise null.
 * Staleness is the caller's decision (`isCacheEntryFresh`) — a stale menu still
 * beats an empty screen when the network is gone.
 */
export function selectCachedMenu<T>(
  cache: PublicMenuCache<T>,
  slug: string,
  lang?: string
): CachedMenuEntry<T> | null {
  const exact = cache[menuCacheKey(slug, lang)];
  if (exact) return exact;
  const prefix = `${slug.trim()}:`;
  let best: CachedMenuEntry<T> | null = null;
  for (const [key, entry] of Object.entries(cache)) {
    if (!key.startsWith(prefix)) continue;
    if (!best || entry.fetchedAt > best.fetchedAt) best = entry;
  }
  return best;
}

/**
 * Drop entries older than `maxAgeMs`, then keep only the newest `maxEntries`.
 * Returns a new object; the input is never mutated.
 */
export function pruneMenuCache<T>(
  cache: PublicMenuCache<T>,
  now: number = Date.now(),
  maxAgeMs: number = MENU_CACHE_MAX_AGE_MS,
  maxEntries: number = MENU_CACHE_MAX_ENTRIES
): PublicMenuCache<T> {
  const kept = Object.entries(cache).filter(
    ([, entry]) => now - entry.fetchedAt <= maxAgeMs
  );
  kept.sort(([, a], [, b]) => b.fetchedAt - a.fetchedAt);
  const next: PublicMenuCache<T> = {};
  for (const [key, value] of kept.slice(0, maxEntries)) {
    next[key] = value;
  }
  return next;
}

/**
 * Store one menu answer in the cache. Returns a new map (pruned like above);
 * the input is never mutated.
 */
export function writeMenuCache<T extends CacheableMenu>(
  cache: PublicMenuCache<T>,
  menu: T,
  now: number = Date.now()
): PublicMenuCache<T> {
  const lang = cacheLangOf(menu);
  return pruneMenuCache(
    { ...cache, [menuCacheKey(menu.slug, lang)]: { menu, fetchedAt: now, lang } },
    now
  );
}
