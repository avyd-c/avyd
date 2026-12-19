/**
 * Per-theme tokens for the one public-menu renderer (`MenuThemeView`).
 *
 * The six menu themes share one DOM structure and one behaviour set; only the
 * class strings below differ. The map is a `Record<MenuThemeId, ThemeSpec>` on
 * purpose: adding a seventh theme to `features/menu/themes.ts` is a compile
 * error here until its palette exists, instead of silently rendering classic.
 *
 * The accent is deliberately NOT part of a spec: the owner overrides it
 * independently of the theme, so the renderer paints it from
 * `resolveMenuAppearance` through the `--menu-accent` / `--menu-accent-on`
 * custom properties and the static arbitrary utilities that read them.
 *
 * PURE DATA + PURE HELPERS: no React, no `window`. `theme-specs.spec.ts` pins
 * the invariants (one spec per theme, every token non-empty, every footer key
 * translated, one layout per card style).
 */
import { normalizeMenuTheme } from "@/features/menu/themes";
import type { MenuThemeId, MenuThemeTone } from "@/features/menu/themes";
import type { MenuCardStyleId } from "@/features/menu/appearance";
import type { PublicStrings } from "@/features/i18n/public-strings";

/** How the hero block is composed. */
export type ThemeHeaderLayout = "centered" | "banner" | "overlay";

/** How the menu's own image is used in the hero. */
export type ThemeHeroStyle = "avatar" | "chip" | "background";

/** Which lucide glyph a kicker line shows (resolved in the renderer). */
export type ThemeKickerIcon = "flame" | "leaf" | "waves" | "flower" | "sun";

/**
 * The existing per-theme footer line this theme reads.
 *
 * A union of dictionary keys rather than free text, so a renamed or dropped
 * string is a compile error and never a blank footer.
 */
export type MenuFooterKey =
  | "menu_footer_classic"
  | "menu_footer_midnight"
  | "menu_footer_garden"
  | "menu_footer_ocean"
  | "menu_footer_blossom"
  | "menu_footer_sunset";

export type ThemeSearchPlaceholderKey =
  | "menu_search_placeholder"
  | "menu_search_placeholder_short";

export type ThemeCategoriesAriaKey =
  | "menu_categories_aria"
  | "menu_category_filter_aria";

/**
 * Everything the shared renderer needs to paint one theme.
 *
 * Colour tokens are self-contained class strings; `cn()` is a naive join, so a
 * token is always applied in one place and never paired with another utility
 * that fights over the same CSS property.
 */
export interface ThemeSpec {
  id: MenuThemeId;
  /** Surface tone the theme paints itself in (dark only for midnight). */
  tone: MenuThemeTone;

  /** Page root: background + base text colour. */
  page: string;
  /** Centred content width, shared by the filter row and the main column. */
  container: string;

  /* ── header ─────────────────────────────────────────────────────────── */
  headerLayout: ThemeHeaderLayout;
  heroStyle: ThemeHeroStyle;
  header: string;
  headerInner: string;
  /** Menu hero image frame (avatar / chip). */
  heroFrame: string;
  /** Fallback block when the menu has no image. */
  heroFallback: string;
  /** Kicker line above the title; `null` renders no kicker. */
  kickerKey: keyof PublicStrings | null;
  kickerIcon: ThemeKickerIcon | null;
  kicker: string;
  title: string;
  description: string;

  /* ── search + category filter ───────────────────────────────────────── */
  searchBox: string;
  searchInput: string;
  searchIcon: string;
  searchPlaceholderKey: ThemeSearchPlaceholderKey;
  /** Sticky filter shell. */
  filterBar: string;
  /**
   * How many categories make the filter row worth showing. Midnight used to
   * show it for a single category, the other themes hid it below two; kept per
   * theme so the unification changes no behaviour.
   */
  filterMinCategories: number;
  /** `aria-label` of the filter row. */
  categoriesAriaKey: ThemeCategoriesAriaKey;
  /** Selected category pill (reads the accent custom properties). */
  pillActive: string;
  /** Idle category pill. */
  pillIdle: string;

  /* ── category sections ──────────────────────────────────────────────── */
  main: string;
  /** Section shell; may be a bare marker for a flat theme. */
  section: string;
  sectionHeader: string;
  /** Optional hairline between the title and the tally (midnight). */
  sectionRule: string | null;
  sectionTitle: string;
  sectionCount: string;
  categoryImage: string;
  categoryFallback: string;

  /* ── item cards ─────────────────────────────────────────────────────── */
  /** Card surface + border colour for the grid variant. */
  cardSurface: string;
  /** Row hover for the list/compact variants. */
  itemHover: string;
  /** Inline-start rule on the list/compact rows. */
  rowAccent: string;
  divider: string;
  heading: string;
  muted: string;
  thumb: string;
  thumbFallback: string;
  unavailable: string;

  /* ── footer ─────────────────────────────────────────────────────────── */
  footer: string;
  footerText: string;
  footerKey: MenuFooterKey;
}

export const THEME_SPECS: Record<MenuThemeId, ThemeSpec> = {
  classic: {
    id: "classic",
    tone: "light",
    page: "bg-amber-50 text-stone-800",
    container: "max-w-3xl",
    headerLayout: "centered",
    heroStyle: "avatar",
    header:
      "relative overflow-hidden bg-gradient-to-b from-ember-100 via-amber-50 to-amber-50",
    headerInner: "max-w-3xl mx-auto px-4 pt-10 pb-6 text-center space-y-4",
    heroFrame:
      "w-28 h-28 rounded-full object-cover mx-auto border-4 border-white shadow-lg",
    heroFallback:
      "w-28 h-28 rounded-full mx-auto border-4 border-white shadow-lg bg-ember-100",
    kickerKey: null,
    kickerIcon: null,
    kicker:
      "flex items-center justify-center gap-1 text-ember-700 text-xs font-semibold tracking-wide",
    title: "text-3xl md:text-4xl font-extrabold text-stone-900",
    description: "text-sm md:text-base text-stone-500 leading-relaxed max-w-xl mx-auto",
    searchBox: "relative max-w-md mx-auto",
    searchInput:
      "w-full ps-10 pe-4 py-2 rounded-xl border border-stone-200 bg-white text-stone-900 placeholder:text-stone-500",
    searchIcon: "text-stone-400",
    searchPlaceholderKey: "menu_search_placeholder",
    filterBar: "sticky top-0 z-10 bg-amber-50 border-b border-stone-200",
    filterMinCategories: 2,
    categoriesAriaKey: "menu_category_filter_aria",
    pillActive:
      "bg-[color:var(--menu-accent)] text-[color:var(--menu-accent-on)] font-semibold border border-[color:var(--menu-accent)]",
    pillIdle:
      "bg-white border border-stone-200 text-stone-700 hover:bg-[color:var(--menu-accent)] hover:text-[color:var(--menu-accent-on)] hover:border-[color:var(--menu-accent)]",
    main: "max-w-3xl mx-auto px-4 py-6 space-y-6",
    section:
      "bg-white rounded-2xl border border-stone-200 shadow-sm overflow-hidden scroll-mt-20",
    sectionHeader: "flex items-center gap-3 p-4 border-b border-stone-200 bg-sand-50",
    sectionRule: null,
    sectionTitle: "text-lg font-bold text-stone-900",
    sectionCount: "text-xs text-stone-500 ms-auto",
    categoryImage: "w-12 h-12 rounded-xl object-cover border border-stone-200",
    categoryFallback: "w-12 h-12 rounded-xl bg-ember-100 border border-stone-200",
    cardSurface: "bg-white border-stone-200",
    itemHover: "hover:bg-stone-50",
    rowAccent: "border-s-4 border-s-transparent",
    divider: "divide-stone-100",
    heading: "font-semibold text-stone-800 text-sm md:text-base",
    muted: "text-xs text-stone-500 leading-relaxed",
    thumb: "rounded-xl object-cover border border-stone-200",
    thumbFallback: "rounded-xl bg-sand-50 border border-stone-200",
    unavailable:
      "text-xs text-red-700 bg-red-50 border border-red-100 rounded-full px-2 py-0.5",
    footer: "px-4 pb-10 pt-2",
    footerText:
      "flex items-center justify-center gap-1 text-xs text-stone-500",
    footerKey: "menu_footer_classic",
  },

  midnight: {
    id: "midnight",
    tone: "dark",
    page: "bg-night-900 text-stone-100",
    container: "max-w-5xl",
    headerLayout: "overlay",
    heroStyle: "background",
    header: "relative overflow-hidden",
    headerInner: "relative max-w-5xl mx-auto px-4 pt-14 pb-8 space-y-4",
    heroFrame: "w-20 h-20 rounded-2xl object-cover border border-white/10",
    heroFallback: "w-20 h-20 rounded-2xl bg-white/5 border border-white/10",
    kickerKey: "menu_digital_menu",
    kickerIcon: "flame",
    kicker:
      "flex items-center gap-1 text-amber-400 text-xs font-semibold tracking-wide",
    title: "text-4xl md:text-5xl font-extrabold text-stone-100 leading-tight",
    description: "text-sm md:text-base text-stone-400 leading-relaxed max-w-2xl",
    searchBox: "relative max-w-md",
    searchInput:
      "w-full ps-10 pe-4 py-2 rounded-xl border border-white/10 bg-night-800 text-stone-100 placeholder:text-stone-500",
    searchIcon: "text-stone-500",
    searchPlaceholderKey: "menu_search_placeholder_short",
    filterBar: "sticky top-0 z-10 bg-night-900 border-b border-white/10",
    filterMinCategories: 1,
    categoriesAriaKey: "menu_category_filter_aria",
    pillActive:
      "bg-[color:var(--menu-accent)] text-[color:var(--menu-accent-on)] font-semibold border border-[color:var(--menu-accent)]",
    pillIdle:
      "bg-night-800 border border-white/10 text-stone-300 hover:bg-[color:var(--menu-accent)] hover:text-[color:var(--menu-accent-on)] hover:border-[color:var(--menu-accent)]",
    main: "max-w-5xl mx-auto px-4 py-8 space-y-10",
    section: "scroll-mt-20",
    sectionHeader: "flex items-center gap-3 mb-4",
    sectionRule: "h-px flex-1 bg-white/10",
    sectionTitle: "text-xl font-bold text-stone-100",
    sectionCount: "text-xs text-stone-500",
    categoryImage: "w-11 h-11 rounded-xl object-cover border border-white/10",
    categoryFallback: "w-11 h-11 rounded-xl bg-white/5 border border-white/10",
    cardSurface: "bg-night-800 border-white/10",
    itemHover: "hover:bg-white/5",
    rowAccent: "border-s-4 border-s-transparent",
    divider: "divide-white/5",
    heading: "font-semibold text-stone-100 text-sm md:text-base",
    muted: "text-xs text-stone-400 leading-relaxed",
    thumb: "rounded-xl object-cover border border-white/10",
    thumbFallback: "rounded-xl bg-white/5 border border-white/10",
    unavailable: "text-xs text-white bg-red-500 rounded-full px-2.5 py-1",
    footer: "border-t border-white/10",
    footerText:
      "max-w-5xl mx-auto px-4 py-6 flex items-center justify-center gap-1 text-xs text-stone-500",
    footerKey: "menu_footer_midnight",
  },

  garden: {
    id: "garden",
    tone: "light",
    page: "bg-emerald-50 text-stone-800",
    container: "max-w-4xl",
    headerLayout: "banner",
    heroStyle: "chip",
    header: "bg-gradient-to-l from-emerald-600 to-emerald-700",
    headerInner: "max-w-4xl mx-auto px-4 py-10 md:py-12 space-y-2",
    heroFrame:
      "w-12 h-12 rounded-xl object-cover border-2 border-emerald-200 shrink-0",
    heroFallback: "w-12 h-12 rounded-xl bg-emerald-500 border-2 border-emerald-200",
    kickerKey: "menu_categories_count",
    kickerIcon: "leaf",
    kicker: "flex items-center gap-2 text-emerald-100 text-sm font-semibold",
    title: "text-3xl md:text-4xl font-extrabold text-white leading-tight",
    description: "text-sm md:text-base text-emerald-50/90 leading-relaxed max-w-2xl",
    searchBox: "relative mt-3 max-w-md",
    searchInput:
      "w-full ps-10 pe-4 py-2 rounded-xl border border-emerald-200 bg-white text-stone-900 placeholder:text-stone-500",
    searchIcon: "text-stone-400",
    searchPlaceholderKey: "menu_search_placeholder",
    filterBar: "sticky top-0 z-10 bg-emerald-50 border-b border-stone-200",
    filterMinCategories: 2,
    categoriesAriaKey: "menu_category_filter_aria",
    pillActive:
      "bg-[color:var(--menu-accent)] text-[color:var(--menu-accent-on)] font-semibold border border-[color:var(--menu-accent)]",
    pillIdle:
      "bg-white border border-emerald-200 text-emerald-800 hover:bg-[color:var(--menu-accent)] hover:border-[color:var(--menu-accent)] hover:text-[color:var(--menu-accent-on)]",
    main: "max-w-4xl mx-auto px-4 py-6 space-y-6",
    section:
      "bg-white rounded-2xl border border-stone-200 shadow-sm overflow-hidden scroll-mt-20",
    sectionHeader: "flex items-center gap-3 p-4 border-b border-stone-200",
    sectionRule: null,
    sectionTitle: "text-lg font-bold text-stone-900",
    sectionCount: "text-xs text-stone-500 ms-auto",
    categoryImage: "w-12 h-12 rounded-lg object-cover border border-emerald-200",
    categoryFallback: "w-12 h-12 rounded-lg bg-emerald-100 border border-emerald-200",
    cardSurface: "bg-white border-emerald-100",
    itemHover: "hover:bg-emerald-50/60",
    rowAccent: "border-s-4 border-s-emerald-600",
    divider: "divide-stone-100",
    heading: "font-semibold text-stone-800 text-sm md:text-base",
    muted: "text-xs text-stone-500 leading-relaxed",
    thumb: "rounded-lg object-cover border border-emerald-100",
    thumbFallback: "rounded-lg bg-emerald-50 border border-emerald-100",
    unavailable:
      "text-xs text-red-500 bg-red-50 border border-red-100 rounded-full px-2 py-0.5",
    footer: "px-4 pb-10 pt-2",
    footerText: "max-w-4xl mx-auto flex items-center justify-center gap-1 text-xs text-stone-500",
    footerKey: "menu_footer_garden",
  },

  ocean: {
    id: "ocean",
    tone: "light",
    page: "bg-sky-50 text-stone-800",
    container: "max-w-5xl",
    headerLayout: "banner",
    heroStyle: "chip",
    header: "bg-gradient-to-l from-sky-700 to-sky-800",
    headerInner: "max-w-5xl mx-auto px-4 py-10 md:py-12 space-y-2",
    heroFrame: "w-12 h-12 rounded-xl object-cover border-2 border-sky-200 shrink-0",
    heroFallback: "w-12 h-12 rounded-xl bg-sky-400 border-2 border-sky-200",
    kickerKey: "menu_digital_menu",
    kickerIcon: "waves",
    kicker: "flex items-center gap-2 text-sky-100 text-sm font-semibold",
    title: "text-3xl md:text-4xl font-extrabold text-white leading-tight",
    description: "text-sm md:text-base text-sky-50/90 leading-relaxed max-w-2xl",
    searchBox: "relative mt-3 max-w-md",
    searchInput:
      "w-full ps-10 pe-4 py-2 rounded-xl border border-sky-200 bg-white text-stone-900 placeholder:text-stone-500",
    searchIcon: "text-stone-400",
    searchPlaceholderKey: "menu_search_placeholder",
    filterBar: "sticky top-0 z-10 bg-sky-50 border-b border-sky-200",
    filterMinCategories: 2,
    categoriesAriaKey: "menu_category_filter_aria",
    pillActive:
      "bg-[color:var(--menu-accent)] text-[color:var(--menu-accent-on)] font-semibold border border-[color:var(--menu-accent)]",
    pillIdle:
      "bg-white border border-sky-200 text-sky-800 hover:bg-[color:var(--menu-accent)] hover:border-[color:var(--menu-accent)] hover:text-[color:var(--menu-accent-on)]",
    main: "max-w-5xl mx-auto px-4 py-6 space-y-6",
    section:
      "bg-white rounded-2xl border border-sky-100 shadow-sm overflow-hidden scroll-mt-20",
    sectionHeader: "flex items-center gap-3 p-4 border-b border-sky-100 bg-sky-50/60",
    sectionRule: null,
    sectionTitle: "text-lg font-bold text-stone-900",
    sectionCount: "text-xs text-stone-500 ms-auto",
    categoryImage: "w-12 h-12 rounded-xl object-cover border border-sky-200",
    categoryFallback: "w-12 h-12 rounded-xl bg-sky-100 border border-sky-200",
    cardSurface: "bg-white border-sky-100",
    itemHover: "hover:bg-sky-50/60",
    rowAccent: "border-s-4 border-s-sky-600",
    divider: "divide-sky-50",
    heading: "font-semibold text-stone-800 text-sm md:text-base",
    muted: "text-xs text-stone-500 leading-relaxed",
    thumb: "rounded-xl object-cover border border-sky-100",
    thumbFallback: "rounded-xl bg-sky-50 border border-sky-100",
    unavailable:
      "text-xs text-red-600 bg-red-50 border border-red-100 rounded-full px-2 py-0.5",
    footer: "px-4 pb-10 pt-2",
    footerText: "max-w-5xl mx-auto flex items-center justify-center gap-1 text-xs text-stone-500",
    footerKey: "menu_footer_ocean",
  },

  blossom: {
    id: "blossom",
    tone: "light",
    page: "bg-rose-50 text-stone-800",
    container: "max-w-3xl",
    headerLayout: "centered",
    heroStyle: "avatar",
    header:
      "relative overflow-hidden bg-gradient-to-b from-rose-100 via-rose-50 to-rose-50",
    headerInner: "max-w-3xl mx-auto px-4 pt-10 pb-6 text-center space-y-4",
    heroFrame:
      "w-24 h-24 rounded-full object-cover mx-auto border-4 border-white shadow-lg",
    heroFallback:
      "w-24 h-24 rounded-full mx-auto border-4 border-white shadow-lg bg-rose-100",
    kickerKey: null,
    kickerIcon: null,
    kicker:
      "flex items-center justify-center gap-1 text-rose-700 text-xs font-semibold tracking-wide",
    title: "text-3xl md:text-4xl font-extrabold text-stone-900",
    description: "text-sm md:text-base text-stone-500 leading-relaxed max-w-xl mx-auto",
    searchBox: "relative max-w-md mx-auto",
    searchInput:
      "w-full ps-10 pe-4 py-2 rounded-xl border border-rose-200 bg-white text-stone-900 placeholder:text-stone-500",
    searchIcon: "text-stone-400",
    searchPlaceholderKey: "menu_search_placeholder",
    filterBar: "sticky top-0 z-10 bg-rose-50 border-b border-rose-200",
    filterMinCategories: 2,
    categoriesAriaKey: "menu_category_filter_aria",
    pillActive:
      "bg-[color:var(--menu-accent)] text-[color:var(--menu-accent-on)] font-semibold border border-[color:var(--menu-accent)]",
    pillIdle:
      "bg-white border border-rose-200 text-rose-800 hover:bg-[color:var(--menu-accent)] hover:border-[color:var(--menu-accent)] hover:text-[color:var(--menu-accent-on)]",
    main: "max-w-3xl mx-auto px-4 py-6 space-y-6",
    section:
      "bg-white rounded-2xl border border-rose-100 shadow-sm overflow-hidden scroll-mt-20",
    sectionHeader: "flex items-center gap-3 p-4 border-b border-rose-100 bg-rose-50/60",
    sectionRule: null,
    sectionTitle: "text-lg font-bold text-stone-900",
    sectionCount: "text-xs text-stone-500 ms-auto",
    categoryImage: "w-12 h-12 rounded-xl object-cover border border-rose-200",
    categoryFallback: "w-12 h-12 rounded-xl bg-rose-100 border border-rose-200",
    cardSurface: "bg-white border-rose-100",
    itemHover: "hover:bg-rose-50/60",
    rowAccent: "border-s-4 border-s-rose-400",
    divider: "divide-rose-50",
    heading: "font-semibold text-stone-800 text-sm md:text-base",
    muted: "text-xs text-stone-500 leading-relaxed",
    thumb: "rounded-xl object-cover border border-rose-100",
    thumbFallback: "rounded-xl bg-rose-50 border border-rose-100",
    unavailable:
      "text-xs text-red-600 bg-red-50 border border-red-100 rounded-full px-2 py-0.5",
    footer: "px-4 pb-10 pt-2",
    footerText: "flex items-center justify-center gap-1 text-xs text-stone-500",
    footerKey: "menu_footer_blossom",
  },

  sunset: {
    id: "sunset",
    tone: "light",
    page: "bg-ember-50 text-stone-800",
    container: "max-w-4xl",
    headerLayout: "banner",
    heroStyle: "chip",
    header: "bg-gradient-to-l from-ember-600 to-amber-500",
    headerInner: "max-w-4xl mx-auto px-4 py-10 md:py-12 space-y-2",
    heroFrame:
      "w-12 h-12 rounded-xl object-cover border-2 border-amber-200 shrink-0",
    heroFallback: "w-12 h-12 rounded-xl bg-amber-300 border-2 border-amber-200",
    kickerKey: "menu_digital_menu",
    kickerIcon: "sun",
    kicker: "flex items-center gap-2 text-amber-100 text-sm font-semibold",
    title: "text-3xl md:text-4xl font-extrabold text-white leading-tight",
    description: "text-sm md:text-base text-amber-50/90 leading-relaxed max-w-2xl",
    searchBox: "relative mt-3 max-w-md",
    searchInput:
      "w-full ps-10 pe-4 py-2 rounded-xl border border-amber-200 bg-white text-stone-900 placeholder:text-stone-500",
    searchIcon: "text-stone-400",
    searchPlaceholderKey: "menu_search_placeholder",
    filterBar: "sticky top-0 z-10 bg-ember-50 border-b border-amber-200",
    filterMinCategories: 2,
    categoriesAriaKey: "menu_category_filter_aria",
    pillActive:
      "bg-[color:var(--menu-accent)] text-[color:var(--menu-accent-on)] font-semibold border border-[color:var(--menu-accent)]",
    pillIdle:
      "bg-white border border-amber-200 text-amber-800 hover:bg-[color:var(--menu-accent)] hover:border-[color:var(--menu-accent)] hover:text-[color:var(--menu-accent-on)]",
    main: "max-w-4xl mx-auto px-4 py-6 space-y-6",
    section:
      "bg-white rounded-2xl border border-amber-100 shadow-sm overflow-hidden scroll-mt-20",
    sectionHeader:
      "flex items-center gap-3 p-4 border-b border-amber-100 bg-amber-50/60",
    sectionRule: null,
    sectionTitle: "text-lg font-bold text-stone-900",
    sectionCount: "text-xs text-stone-500 ms-auto",
    categoryImage: "w-12 h-12 rounded-xl object-cover border border-amber-200",
    categoryFallback: "w-12 h-12 rounded-xl bg-amber-100 border border-amber-200",
    cardSurface: "bg-white border-amber-100",
    itemHover: "hover:bg-amber-50/60",
    rowAccent: "border-s-4 border-s-amber-500",
    divider: "divide-amber-50",
    heading: "font-semibold text-stone-800 text-sm md:text-base",
    muted: "text-xs text-stone-500 leading-relaxed",
    thumb: "rounded-xl object-cover border border-amber-100",
    thumbFallback: "rounded-xl bg-amber-50 border border-amber-100",
    unavailable:
      "text-xs text-red-600 bg-red-50 border border-red-100 rounded-full px-2 py-0.5",
    footer: "px-4 pb-10 pt-2",
    footerText: "max-w-4xl mx-auto flex items-center justify-center gap-1 text-xs text-stone-500",
    footerKey: "menu_footer_sunset",
  },
};

/**
 * Spec for a theme id, falling back to classic for a stale value.
 *
 * Mirrors `normalizeMenuTheme` so a hand-edited payload or an old cached menu
 * never renders an undefined spec.
 */
export function themeSpec(value: unknown): ThemeSpec {
  return THEME_SPECS[normalizeMenuTheme(value)];
}

/* ---------------------------------------------------------------- layouts */

export interface ItemCardLayout {
  /** Which of the three card styles this is. */
  variant: MenuCardStyleId;
  /** Wrapper around a category's items. */
  items: string;
  /** The card/row itself, before the theme's surface classes. */
  card: string;
  /** Thumbnail frame (size only; the theme adds rounding and borders). */
  thumbnail: string;
  thumbnailWidth: number;
  thumbnailHeight: number;
  /** Description clamp. */
  description: string;
  /** Upload derivative the thumbnail / cover asks for. */
  imageVariant: "thumb" | "medium";
}

/**
 * The layout half of a card style: identical under every theme, because the
 * owner picks the card style independently from the palette.
 */
const ITEM_CARD_LAYOUTS: Record<MenuCardStyleId, ItemCardLayout> = {
  list: {
    variant: "list",
    items: "divide-y",
    card: "flex gap-3 p-4",
    thumbnail: "w-20 h-20 shrink-0",
    thumbnailWidth: 80,
    thumbnailHeight: 80,
    description: "line-clamp-2",
    imageVariant: "thumb",
  },
  grid: {
    variant: "grid",
    items: "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4",
    card: "flex flex-col overflow-hidden",
    thumbnail: "h-40 w-full",
    thumbnailWidth: 640,
    thumbnailHeight: 360,
    description: "line-clamp-2",
    imageVariant: "medium",
  },
  compact: {
    variant: "compact",
    items: "divide-y",
    card: "flex gap-2 px-3 py-2",
    thumbnail: "w-12 h-12 shrink-0",
    thumbnailWidth: 48,
    thumbnailHeight: 48,
    description: "line-clamp-1",
    imageVariant: "thumb",
  },
};

/** Lookup for one card style. Returns a stable object shared by every render. */
export function itemCardLayout(style: MenuCardStyleId): ItemCardLayout {
  return ITEM_CARD_LAYOUTS[style];
}
