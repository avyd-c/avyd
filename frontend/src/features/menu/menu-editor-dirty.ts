/**
 * The section dirty math of the menu editor page, as pure functions.
 *
 * Each section (appearance / languages / settings) is dirty exactly when
 * its normalized form values differ from the last server snapshot — never
 * from raw `isDirty`, because the editor appends blank translation rows the
 * server discards, the language list's order alone means nothing, and an
 * empty slug box means "keep the current slug", not "no slug". Keeping the
 * comparisons here (instead of inside the page component) is what lets
 * vitest pin them: each rule above has a spec case.
 */
import {
  normalizeMenuAccent,
  normalizeMenuCardStyle,
} from "./appearance";
import { DEFAULT_MENU_LANGUAGE, MENU_LANGUAGES } from "./languages";
import { normalizeMenuTheme } from "./themes";

/* ------------------------------------------------------------------- types */

export interface AppearanceSnapshot {
  theme?: unknown;
  accent?: unknown;
  cardStyle?: unknown;
}

export interface LanguagesSnapshot {
  languages?: readonly string[];
  defaultLanguage?: string;
  translations?: readonly {
    lang: string;
    name?: string;
    description?: string;
  }[];
}

export interface SettingsSnapshot {
  name?: string;
  description?: string;
  slug?: string;
  image?: unknown;
}

/** The server side of every comparison, structurally (see `LoadedMenu`). */
export interface MenuSectionBaseline {
  name: string;
  slug?: string | null;
  description?: string | null;
  theme?: string | null;
  accent?: string | null;
  cardStyle?: string | null;
  languages?: readonly string[] | null;
  defaultLanguage?: string | null;
  translations?: readonly {
    lang: string;
    name?: string;
    description?: string;
  }[] | null;
}

/* ----------------------------------------------------------------- helpers */

/** Canonical language order (MENU_LANGUAGES), so order alone is never dirty. */
export const canonicalLanguageOrder = (
  list: readonly string[] | null | undefined
): string[] => {
  const arr = list ?? [];
  const known = MENU_LANGUAGES.map((l) => l.code).filter((c) =>
    arr.includes(c)
  );
  const extra = arr.filter(
    (c) => !MENU_LANGUAGES.some((l) => l.code === c)
  );
  return [...known, ...extra];
};

/**
 * Translation rows worth comparing: the editor appends an empty row per
 * enabled language and the server discards empty rows, so an all-blank row
 * is the same state as no row at all.
 */
export const comparableTranslations = (
  rows: LanguagesSnapshot["translations"] | MenuSectionBaseline["translations"]
) =>
  (rows ?? [])
    .filter(
      (row) =>
        (row.name ?? "").trim() !== "" || (row.description ?? "").trim() !== ""
    )
    .map((row) => ({
      lang: row.lang,
      name: row.name ?? "",
      description: row.description ?? "",
    }));

/** Structural equality for form snapshots; a `File` equals only itself. */
export function valuesEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a instanceof File || b instanceof File) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    return (
      a.length === b.length && a.every((value, i) => valuesEqual(value, b[i]))
    );
  }
  if (a && b && typeof a === "object" && typeof b === "object") {
    const left = a as Record<string, unknown>;
    const right = b as Record<string, unknown>;
    const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
    for (const key of keys) {
      if (!valuesEqual(left[key], right[key])) return false;
    }
    return true;
  }
  return false;
}

/**
 * A keepable copy of form values (File instances stay by reference) so a
 * submitted snapshot survives later form edits.
 */
export function snapshotValues(value: unknown): unknown {
  if (value instanceof File) return value;
  if (Array.isArray(value)) return value.map(snapshotValues);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(
      value as Record<string, unknown>
    )) {
      out[key] = snapshotValues(entry);
    }
    return out;
  }
  return value;
}

/* ------------------------------------------------------------------- dirty */

export const appearanceDirtyOf = (
  values: AppearanceSnapshot | undefined,
  menu: MenuSectionBaseline
): boolean =>
  normalizeMenuTheme(values?.theme) !== normalizeMenuTheme(menu.theme) ||
  normalizeMenuAccent(values?.accent) !== normalizeMenuAccent(menu.accent) ||
  normalizeMenuCardStyle(values?.cardStyle) !==
    normalizeMenuCardStyle(menu.cardStyle);

export const languagesDirtyOf = (
  values: LanguagesSnapshot | undefined,
  menu: MenuSectionBaseline
): boolean => {
  const languages = canonicalLanguageOrder(values?.languages);
  const baseline = canonicalLanguageOrder(
    menu.languages?.length ? menu.languages : [DEFAULT_MENU_LANGUAGE]
  );
  if (!valuesEqual(languages, baseline)) return true;
  const effectiveDefault = languages.includes(values?.defaultLanguage ?? "")
    ? (values?.defaultLanguage as string)
    : (languages[0] ?? DEFAULT_MENU_LANGUAGE);
  const baselineDefault =
    menu.defaultLanguage || baseline[0] || DEFAULT_MENU_LANGUAGE;
  if (effectiveDefault !== baselineDefault) return true;
  return !valuesEqual(
    comparableTranslations(values?.translations),
    comparableTranslations(menu.translations)
  );
};

export const settingsDirtyOf = (
  values: SettingsSnapshot | undefined,
  menu: MenuSectionBaseline
): boolean => {
  if ((values?.name ?? "") !== menu.name) return true;
  const slug = (values?.slug ?? "").trim().toLowerCase();
  if (slug && slug !== menu.slug) return true;
  if ((values?.description ?? "") !== (menu.description ?? "")) return true;
  return (
    values?.image instanceof File ||
    (typeof values?.image === "string" && values.image !== "")
  );
};
