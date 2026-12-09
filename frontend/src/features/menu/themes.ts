export const MENU_THEMES = ["classic", "midnight", "garden"] as const;

export type MenuThemeId = (typeof MENU_THEMES)[number];

export const DEFAULT_MENU_THEME: MenuThemeId = "classic";

export interface MenuThemeMeta {
  id: MenuThemeId;
  label: string;
  description: string;
}

export const MENU_THEME_OPTIONS: MenuThemeMeta[] = [
  {
    id: "classic",
    label: "کلاسیک",
    description: "روشن و گرم؛ مناسب رستوران‌های سنتی و خانوادگی",
  },
  {
    id: "midnight",
    label: "نیمه‌شب",
    description: "تیره و مدرن؛ مناسب کافه‌ها و رستوران‌های لوکس",
  },
  {
    id: "garden",
    label: "باغ",
    description: "سبز و تازه؛ مناسب کافه‌های گیاهی، سالادبار و فروشگاه‌های ارگانیک",
  },
];

export function isMenuTheme(value: unknown): value is MenuThemeId {
  return (
    typeof value === "string" &&
    (MENU_THEMES as readonly string[]).includes(value)
  );
}

export function normalizeMenuTheme(value: unknown): MenuThemeId {
  return isMenuTheme(value) ? value : DEFAULT_MENU_THEME;
}

/**
 * The surface tone a theme paints itself in.
 *
 * A menu theme owns its palette end to end, so chrome that has to blend with the
 * menu it sits on top of — the cart bar, the "my orders" pill — asks this
 * instead of testing for one specific id. Comparing against `"midnight"` inline
 * silently mis-colours every theme added later, which is exactly what happened
 * to `garden` before this helper existed.
 */
export function isDarkMenuTheme(value: unknown): boolean {
  return normalizeMenuTheme(value) === "midnight";
}

export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Generate a short unique-friendly slug (server re-checks uniqueness). */
export function generateShortSlug(): string {
  const rand = Math.random().toString(36).slice(2, 8).toLowerCase();
  return `menu-${rand}`;
}

/** Transliterate a free-text slug input into a URL-safe slug. */
export function slugify(input: string): string {
  return (input ?? "")
    .toString()
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "");
}
