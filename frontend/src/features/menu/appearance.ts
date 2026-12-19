/**
 * The appearance model of a menu: the accent palette, the item-card style and
 * the resolver that turns the three nullable wire fields into one concrete look.
 *
 * `accent` and `cardStyle` are nullable on the wire on purpose: `null` means
 * "the theme decides", so a menu only stores what the owner actually overrode
 * and a theme change keeps working for everything they did not. Everything here
 * is pure data and pure functions — the theme catalog lives in `themes.ts`, and
 * no component is imported in either direction.
 */
import { MENU_THEME_OPTIONS, normalizeMenuTheme } from "./themes";
import type { MenuThemeId } from "./themes";

/* ----------------------------------------------------------------- accents */

export const MENU_ACCENTS = [
  "espresso",
  "caramel",
  "terracotta",
  "sage",
  "sky",
  "plum",
  "saffron",
  "rose",
] as const;

export type MenuAccentId = (typeof MENU_ACCENTS)[number];

export interface MenuAccentMeta {
  id: MenuAccentId;
  label: string;
  description: string;
  hex: string;
  /**
   * The accent dark enough to be body text on a light surface (WCAG AA).
   * `hex` is a fill colour; using it as text fails for the light accents.
   */
  textHex: string;
  /** The text tone the accent carries: `light` means light text goes on it. */
  on: "light" | "dark";
  onHex: string;
}

export const MENU_ACCENT_OPTIONS: readonly MenuAccentMeta[] = [
  {
    id: "espresso",
    label: "اسپرسو",
    description: "قهوه‌ای گرم و رسمی؛ رنگ برند آوید",
    hex: "#6f4a32",
    textHex: "#6f4a32",
    on: "light",
    onHex: "#ffffff",
  },
  {
    id: "caramel",
    label: "کارامل",
    description: "طلایی ملایم؛ گرم و دوستانه",
    hex: "#b98045",
    textHex: "#8a5a24",
    on: "dark",
    onHex: "#1c1917",
  },
  {
    id: "terracotta",
    label: "تراکوتا",
    description: "نارنجی خاکی؛ پرانرژی و اشتها‌آور",
    hex: "#c2410c",
    textHex: "#c2410c",
    on: "light",
    onHex: "#ffffff",
  },
  {
    id: "sage",
    label: "مریم‌گزی",
    description: "سبز آرام؛ تازه و طبیعی",
    hex: "#567d46",
    textHex: "#567d46",
    on: "light",
    onHex: "#ffffff",
  },
  {
    id: "sky",
    label: "آسمانی",
    description: "آبی خنک؛ تمیز و مدرن",
    hex: "#0369a1",
    textHex: "#0369a1",
    on: "light",
    onHex: "#ffffff",
  },
  {
    id: "plum",
    label: "آلویی",
    description: "بنفش عمیق؛ خاص و لوکس",
    hex: "#7e22ce",
    textHex: "#7e22ce",
    on: "light",
    onHex: "#ffffff",
  },
  {
    id: "saffron",
    label: "زعفرانی",
    description: "طلایی ایرانی؛ گرم و اصیل",
    hex: "#d97706",
    textHex: "#a16207",
    on: "dark",
    onHex: "#1c1917",
  },
  {
    id: "rose",
    label: "گلبهی",
    description: "صورتی عمیق؛ شیرین و صمیمی",
    hex: "#be123c",
    textHex: "#be123c",
    on: "light",
    onHex: "#ffffff",
  },
];

/* ------------------------------------------------------------- card styles */

export const MENU_CARD_STYLES = ["list", "grid", "compact"] as const;

export type MenuCardStyleId = (typeof MENU_CARD_STYLES)[number];

/**
 * The "follow the theme" sentinel accepted on writes.
 *
 * Responses always carry `null` for that state; the literal only exists so a
 * client can CLEAR a stored override (a multipart body has no null, and an
 * omitted field means "keep the stored value").
 */
export const MENU_APPEARANCE_AUTO = "auto";

/** What a create/update body may carry for `accent` (an id or the sentinel). */
export const MENU_ACCENT_INPUTS = [
  ...MENU_ACCENTS,
  MENU_APPEARANCE_AUTO,
] as const;

/** What a create/update body may carry for `cardStyle` (an id or the sentinel). */
export const MENU_CARD_STYLE_INPUTS = [
  ...MENU_CARD_STYLES,
  MENU_APPEARANCE_AUTO,
] as const;

export interface MenuCardStyleMeta {
  id: MenuCardStyleId;
  label: string;
  description: string;
}

export const MENU_CARD_STYLE_OPTIONS: readonly MenuCardStyleMeta[] = [
  {
    id: "list",
    label: "فهرست",
    description: "هر آیتم یک ردیف با عکس کوچک کنار متن؛ خوانا برای منوهای کوتاه",
  },
  {
    id: "grid",
    label: "شبکه‌ای",
    description: "کارت‌های دو یا سه‌ستونه با عکس بزرگ؛ مناسب منوهای تصویری",
  },
  {
    id: "compact",
    label: "فشرده",
    description: "ردیف‌های کوتاه و چگال؛ مناسب منوهای بلند با آیتم‌های زیاد",
  },
];

/* ---------------------------------------------------------------- defaults */

/**
 * What each theme picks when the menu stores no override.
 *
 * Keyed by `MenuThemeId`, so adding a theme to the catalog is a compile error
 * here until it gets a default accent and a default card style.
 */
export const THEME_DEFAULT_ACCENT: Record<MenuThemeId, MenuAccentId> = {
  classic: "espresso",
  midnight: "saffron",
  garden: "sage",
  ocean: "sky",
  blossom: "rose",
  sunset: "terracotta",
};

export const THEME_DEFAULT_CARD_STYLE: Record<MenuThemeId, MenuCardStyleId> = {
  classic: "list",
  midnight: "grid",
  garden: "list",
  ocean: "grid",
  blossom: "grid",
  sunset: "list",
};

/* ------------------------------------------------------------------ guards */

export function isMenuAccent(value: unknown): value is MenuAccentId {
  return (
    typeof value === "string" &&
    (MENU_ACCENTS as readonly string[]).includes(value)
  );
}

export function isMenuCardStyle(value: unknown): value is MenuCardStyleId {
  return (
    typeof value === "string" &&
    (MENU_CARD_STYLES as readonly string[]).includes(value)
  );
}

/**
 * A stored accent, or `null` for "the theme decides".
 *
 * Unknown values normalize to `null` on read: a menu written by a newer client
 * (or a hand-edited payload) must not resolve to a broken palette.
 */
export function normalizeMenuAccent(value: unknown): MenuAccentId | null {
  return isMenuAccent(value) ? value : null;
}

/** {@link normalizeMenuAccent} for the item-card style. */
export function normalizeMenuCardStyle(value: unknown): MenuCardStyleId | null {
  return isMenuCardStyle(value) ? value : null;
}

/* ------------------------------------------------------------------ lookup */

export function menuAccentMeta(id: MenuAccentId): MenuAccentMeta {
  return (
    MENU_ACCENT_OPTIONS.find((option) => option.id === id) ??
    MENU_ACCENT_OPTIONS[0]
  );
}

export function menuCardStyleMeta(id: MenuCardStyleId): MenuCardStyleMeta {
  return (
    MENU_CARD_STYLE_OPTIONS.find((option) => option.id === id) ??
    MENU_CARD_STYLE_OPTIONS[0]
  );
}

/* ---------------------------------------------------------------- resolver */

export interface ResolvedMenuAppearance {
  theme: MenuThemeId;
  tone: "light" | "dark";
  accent: MenuAccentId;
  accentHex: string;
  /** Accessible accent for text on a light surface (see MenuAccentMeta). */
  accentTextHex: string;
  accentOn: "light" | "dark";
  accentOnHex: string;
  cardStyle: MenuCardStyleId;
  accentOverridden: boolean;
  cardStyleOverridden: boolean;
}

/**
 * The one concrete look behind the three nullable wire fields.
 *
 * Unknown/blank values are treated exactly like `null` (the theme decides), and
 * an explicit value always wins over the theme default. The `*Overridden` flags
 * say whether the caller supplied that value or the theme picked it, so an
 * editor can show "following the theme" without re-normalizing the input.
 */
export function resolveMenuAppearance(input: {
  theme?: unknown;
  accent?: unknown;
  cardStyle?: unknown;
}): ResolvedMenuAppearance {
  const theme = normalizeMenuTheme(input.theme);
  const themeMeta =
    MENU_THEME_OPTIONS.find((option) => option.id === theme) ??
    MENU_THEME_OPTIONS[0];
  const accent = normalizeMenuAccent(input.accent);
  const cardStyle = normalizeMenuCardStyle(input.cardStyle);
  const resolvedAccent = accent ?? THEME_DEFAULT_ACCENT[theme];
  const resolvedCardStyle = cardStyle ?? THEME_DEFAULT_CARD_STYLE[theme];
  const accentMeta = menuAccentMeta(resolvedAccent);

  return {
    theme,
    tone: themeMeta.tone,
    accent: resolvedAccent,
    accentHex: accentMeta.hex,
    accentTextHex: accentMeta.textHex,
    accentOn: accentMeta.on,
    accentOnHex: accentMeta.onHex,
    cardStyle: resolvedCardStyle,
    accentOverridden: accent !== null,
    cardStyleOverridden: cardStyle !== null,
  };
}

/**
 * Carry an appearance selection over to a newly picked theme.
 *
 * A selection that was just the OLD theme's default becomes `null` so it
 * follows the new theme; an explicit non-default selection is the owner's
 * choice and is kept. `null` stays `null`.
 */
export function appearanceAfterThemeChange(
  current: {
    theme: MenuThemeId;
    accent: MenuAccentId | null;
    cardStyle: MenuCardStyleId | null;
  },
  nextTheme: MenuThemeId
): {
  theme: MenuThemeId;
  accent: MenuAccentId | null;
  cardStyle: MenuCardStyleId | null;
} {
  return {
    theme: nextTheme,
    accent:
      current.accent === THEME_DEFAULT_ACCENT[current.theme]
        ? null
        : current.accent,
    cardStyle:
      current.cardStyle === THEME_DEFAULT_CARD_STYLE[current.theme]
        ? null
        : current.cardStyle,
  };
}
