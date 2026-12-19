export const MENU_THEMES = [
  "classic",
  "midnight",
  "garden",
  "ocean",
  "blossom",
  "sunset",
] as const;

export type MenuThemeId = (typeof MENU_THEMES)[number];

export const DEFAULT_MENU_THEME: MenuThemeId = "classic";

/** The surface tone a theme paints itself in. */
export type MenuThemeTone = "light" | "dark";

/**
 * The four colours a theme preview tile paints itself with, as literal hexes.
 *
 * These are the restaurant's menu palette, not dashboard design-system tokens,
 * so they stay plain values a component can put in a `style` attribute.
 */
export interface MenuThemePreview {
  background: string;
  surface: string;
  text: string;
  accent: string;
}

export interface MenuThemeMeta {
  id: MenuThemeId;
  label: string;
  description: string;
  tone: MenuThemeTone;
  preview: MenuThemePreview;
}

export const MENU_THEME_OPTIONS: MenuThemeMeta[] = [
  {
    id: "classic",
    label: "کلاسیک",
    description: "روشن و گرم؛ مناسب رستوران‌های سنتی و خانوادگی",
    tone: "light",
    preview: {
      background: "#fdf6ea",
      surface: "#ffffff",
      text: "#292524",
      accent: "#6f4a32",
    },
  },
  {
    id: "midnight",
    label: "نیمه‌شب",
    description: "تیره و مدرن؛ مناسب کافه‌ها و رستوران‌های لوکس",
    tone: "dark",
    preview: {
      background: "#1a110c",
      surface: "#241811",
      text: "#f5f5f4",
      accent: "#d97706",
    },
  },
  {
    id: "garden",
    label: "باغ",
    description: "سبز و تازه؛ مناسب کافه‌های گیاهی، سالادبار و فروشگاه‌های ارگانیک",
    tone: "light",
    preview: {
      background: "#ecfdf5",
      surface: "#ffffff",
      text: "#292524",
      accent: "#567d46",
    },
  },
  {
    id: "ocean",
    label: "اقیانوس",
    description: "آبی و آرام؛ مناسب غذای دریایی، فست‌فود ساحلی و کافه‌های خنک",
    tone: "light",
    preview: {
      background: "#eff6ff",
      surface: "#ffffff",
      text: "#1e293b",
      accent: "#0369a1",
    },
  },
  {
    id: "blossom",
    label: "شکوفه",
    description: "صورتی و لطیف؛ مناسب دسر، شیرینی، بستنی و گل‌فروشی‌ها",
    tone: "light",
    preview: {
      background: "#fdf2f8",
      surface: "#ffffff",
      text: "#292524",
      accent: "#be123c",
    },
  },
  {
    id: "sunset",
    label: "غروب",
    description: "نارنجی و پرانرژی؛ مناسب برگر، فست‌فود و غذای خیابانی",
    tone: "light",
    preview: {
      background: "#fff7ed",
      surface: "#ffffff",
      text: "#292524",
      accent: "#c2410c",
    },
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
 *
 * The answer comes from the catalog's `tone`, so a new theme is classified by
 * its own metadata instead of by another hand-written list.
 */
export function isDarkMenuTheme(value: unknown): boolean {
  const id = normalizeMenuTheme(value);
  return MENU_THEME_OPTIONS.find((option) => option.id === id)?.tone === "dark";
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
