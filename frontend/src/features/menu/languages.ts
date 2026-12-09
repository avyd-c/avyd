export const MENU_LANGUAGES = [
  { code: "fa", label: "فارسی", dir: "rtl" },
  { code: "en", label: "English", dir: "ltr" },
  { code: "ar", label: "العربية", dir: "rtl" },
  { code: "tr", label: "Türkçe", dir: "ltr" },
] as const;

export type MenuLanguageCode = (typeof MENU_LANGUAGES)[number]["code"];

export const DEFAULT_MENU_LANGUAGE = "fa";

export const MENU_LANGUAGE_CODES = MENU_LANGUAGES.map((l) => l.code);

export function languageLabel(code: string): string {
  return MENU_LANGUAGES.find((l) => l.code === code)?.label ?? code;
}

export function languageDir(code: string): "rtl" | "ltr" {
  return MENU_LANGUAGES.find((l) => l.code === code)?.dir ?? "rtl";
}

export interface TranslationEntry {
  lang: string;
  name?: string;
  description?: string;
}

/** Languages that need explicit translations (enabled minus default). */
export function translatableLanguages(
  languages: string[] | undefined,
  defaultLanguage: string | undefined
): string[] {
  const def = defaultLanguage || DEFAULT_MENU_LANGUAGE;
  return (languages ?? [DEFAULT_MENU_LANGUAGE]).filter((l) => l !== def);
}
