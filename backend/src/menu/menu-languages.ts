export const MENU_LANGUAGES = ['fa', 'en', 'ar', 'tr'] as const;
export type MenuLanguage = (typeof MENU_LANGUAGES)[number];

export const DEFAULT_MENU_LANGUAGE: MenuLanguage = 'fa';

/** BCP-47-ish codes accepted for menu content (e.g. `fa`, `en`). */
export const MENU_LANGUAGE_PATTERN = /^[a-z]{2}(-[A-Za-z]{2})?$/;

export function isMenuLanguage(value: unknown): value is MenuLanguage {
  return (
    typeof value === 'string' &&
    (MENU_LANGUAGES as readonly string[]).includes(value.toLowerCase())
  );
}

export function normalizeMenuLanguage(value: unknown): MenuLanguage | null {
  if (typeof value !== 'string') return null;
  const lower = value.trim().toLowerCase();
  return isMenuLanguage(lower) ? lower : null;
}

export interface NormalizedMenuLanguages {
  languages: MenuLanguage[];
  defaultLanguage: MenuLanguage;
}

/**
 * Normalize user-supplied languages + default language.
 * Unknown codes are dropped; the default is always included.
 * Empty input resolves to Persian-only (`['fa']`).
 */
export function normalizeMenuLanguages(
  languages?: unknown,
  defaultLanguage?: unknown,
): NormalizedMenuLanguages {
  const list: MenuLanguage[] = [];
  if (Array.isArray(languages)) {
    for (const entry of languages) {
      const lang = normalizeMenuLanguage(entry);
      if (lang && !list.includes(lang)) list.push(lang);
    }
  }
  if (list.length === 0) list.push(DEFAULT_MENU_LANGUAGE);
  let def = normalizeMenuLanguage(defaultLanguage);
  if (def && !list.includes(def)) list.push(def);
  if (!def || !list.includes(def)) def = list[0];
  return { languages: list, defaultLanguage: def };
}
