import { DEFAULT_MENU_LANGUAGE, normalizeMenuLanguage } from './menu-languages';

export interface TranslationEntry {
  lang: string;
  name?: string;
  description?: string;
}

export interface LocalizableItem {
  name: string;
  description: string;
  translations?: TranslationEntry[];
}

export interface LocalizableCategory {
  name: string;
  translations?: TranslationEntry[];
  items: LocalizableItem[];
}

export interface LocalizableMenu {
  name: string;
  description: string;
  languages?: string[];
  defaultLanguage?: string;
  translations?: TranslationEntry[];
  categories: LocalizableCategory[];
}

function pickText(
  baseValue: string,
  translations: TranslationEntry[] | undefined,
  lang: string,
  defaultLang: string,
  field: 'name' | 'description',
): string {
  if (!Array.isArray(translations)) return baseValue;
  const find = (code: string): string | undefined => {
    const entry = translations.find((t) => t.lang === code);
    const text = entry?.[field]?.trim();
    return text ? text : undefined;
  };
  return (
    find(lang) ??
    (lang === defaultLang ? baseValue : (find(defaultLang) ?? baseValue))
  );
}

/**
 * Sanitize user-supplied translation entries: drop lang-less rows, keep the
 * first entry per language, drop fully-empty rows. Set `requireName` for
 * entities (like categories) where a translation without a name is useless.
 */
export function dedupeTranslations<T extends TranslationEntry>(
  entries: T[] | undefined,
  opts: { requireName?: boolean } = {},
): T[] {
  if (!Array.isArray(entries)) return [];
  const seen = new Set<string>();
  const out: T[] = [];
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue;
    const lang =
      typeof entry.lang === 'string' ? entry.lang.trim().toLowerCase() : '';
    if (!lang || seen.has(lang)) continue;
    const name = entry.name?.trim() ?? '';
    const description = entry.description?.trim() ?? '';
    if (opts.requireName && !name) continue;
    if (!name && !description) continue;
    seen.add(lang);
    out.push({ ...entry, lang } as T);
  }
  return out;
}

/**
 * Merge one translated field into an entity's translation rows.
 *
 * The row for `lang` is replaced outright, the other rows are kept in place,
 * and the result is deduped: an empty row must never reach the database,
 * where `dedupeTranslations` would drop it anyway — but a caller that reads
 * the returned array (the whole-menu translation pass) must see the same
 * rows the next write would persist.
 *
 * A row for a language the entity does not translate is not created here:
 * `lang` is always one the caller has already checked against the menu.
 */
export function mergeTranslation(
  existing: TranslationEntry[] | undefined,
  lang: string,
  patch: { name?: string; description?: string },
): TranslationEntry[] {
  const rows = Array.isArray(existing) ? existing : [];
  const current = rows.find((t) => t.lang === lang);
  const name = patch.name?.trim() || current?.name?.trim() || '';
  const description =
    patch.description?.trim() || current?.description?.trim() || '';
  const merged: TranslationEntry = { lang, name, description };

  return dedupeTranslations([...rows.filter((t) => t.lang !== lang), merged]);
}

export function localizeField(
  baseValue: string,
  translations: TranslationEntry[] | undefined,
  lang: string,
  defaultLang: string,
  field: 'name' | 'description',
): string {
  return pickText(baseValue ?? '', translations, lang, defaultLang, field);
}

/**
 * Localize a menu response for public display.
 * Fallback chain per field: requested language → menu default → base value.
 * Unknown or disabled languages resolve to the menu default language.
 */
export function localizeMenu<T extends LocalizableMenu>(
  menu: T,
  requestedLang?: string,
): T & { lang: string } {
  const defaultLang =
    normalizeMenuLanguage(menu.defaultLanguage) ?? DEFAULT_MENU_LANGUAGE;
  const enabled = Array.isArray(menu.languages) ? menu.languages : [];
  const normalized = normalizeMenuLanguage(requestedLang);
  const lang =
    normalized && enabled.includes(normalized) ? normalized : defaultLang;

  return {
    ...menu,
    lang,
    name: localizeField(
      menu.name,
      menu.translations,
      lang,
      defaultLang,
      'name',
    ),
    description: localizeField(
      menu.description,
      menu.translations,
      lang,
      defaultLang,
      'description',
    ),
    categories: menu.categories.map((category) => ({
      ...category,
      name: localizeField(
        category.name,
        category.translations,
        lang,
        defaultLang,
        'name',
      ),
      items: category.items.map((item) => ({
        ...item,
        name: localizeField(
          item.name,
          item.translations,
          lang,
          defaultLang,
          'name',
        ),
        description: localizeField(
          item.description,
          item.translations,
          lang,
          defaultLang,
          'description',
        ),
      })),
    })),
  };
}
