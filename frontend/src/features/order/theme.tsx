import { normalizeMenuTheme } from "@/features/menu/themes";
import type { MenuThemeId } from "@/features/menu/themes";

/**
 * Palette tokens for the customer-facing order pages (checkout, tracking,
 * "my orders"), so they look like the menu they belong to instead of a fixed
 * light-amber page.
 *
 * Each value is a self-contained Tailwind class string copied verbatim from the
 * matching component in `src/components/menus/themes/`. `cn()` is a naive
 * filter-and-join with no `twMerge`, so a token must never be paired with
 * another utility that fights over the same CSS property.
 *
 * None of the six themes has `dark:` variants, on purpose: their palette is
 * chosen by the restaurant owner, not by the visitor's system preference —
 * exactly like the theme components. The order pages are server-rendered, so a
 * `dark:` pair would only resolve after `next-themes` hydrates and the page
 * would flash light before going dark.
 */
export interface OrderThemeTokens {
  /** Page background, behind everything. */
  page: string;
  /** Card / section surface. */
  surface: string;
  surfaceBorder: string;
  /** Horizontal rule / list divider. */
  divider: string;
  /** Background of the tracking stepper's connector rail and chips. */
  rail: string;
  /** Body text. */
  text: string;
  /** Headings, order number. */
  heading: string;
  /** Secondary text. */
  muted: string;
  /** Tertiary / placeholder. */
  faint: string;
  /** Accent text: prices, active step. */
  accent: string;
  /** Accent background for non-interactive fills (progress connectors). */
  accentBg: string;
  /** Accent as a solid button: bg + hover + text colour in one string. */
  accentSolid: string;
  /**
   * Destructive action (cancelling an order) as a solid button. Kept separate
   * from `accentSolid` so a destructive step never looks like the primary CTA.
   */
  destructiveSolid: string;
  /** Input background. */
  field: string;
  fieldBorder: string;
  /** Focus ring, used as `focus:ring-<x>`. */
  focusRing: string;
  /** Inline error text. */
  error: string;
  /** Error callout surface + border. */
  errorSurface: string;
  /** Success / completed step. */
  success: string;
}

const CLASSIC_TOKENS: OrderThemeTokens = {
  page: "bg-amber-50",
  surface: "bg-white",
  surfaceBorder: "border-ember-100",
  divider: "divide-sand-50",
  rail: "bg-ember-100",
  text: "text-stone-800",
  heading: "text-stone-900",
  muted: "text-stone-500",
  faint: "text-stone-500",
  accent: "text-ember-700",
  accentBg: "bg-ember-500",
  accentSolid: "bg-ember-500 text-white hover:bg-ember-600",
  destructiveSolid: "bg-red-600 text-white hover:bg-red-700",
  field: "bg-white",
  fieldBorder: "border-stone-300/60",
  focusRing: "focus:ring-ember-500",
  error: "text-red-500",
  errorSurface: "bg-red-50 border-red-100",
  success: "text-green-600",
};

const MIDNIGHT_TOKENS: OrderThemeTokens = {
  page: "bg-zinc-950",
  surface: "bg-zinc-900",
  surfaceBorder: "border-zinc-800",
  divider: "divide-zinc-800",
  rail: "bg-zinc-800",
  text: "text-zinc-100",
  heading: "text-zinc-50",
  muted: "text-zinc-400",
  faint: "text-zinc-500",
  accent: "text-amber-400",
  accentBg: "bg-amber-400",
  accentSolid: "bg-amber-400 text-zinc-950 hover:bg-amber-300",
  destructiveSolid: "bg-red-500 text-white hover:bg-red-400",
  field: "bg-zinc-900",
  fieldBorder: "border-zinc-800",
  focusRing: "focus:ring-amber-400",
  error: "text-red-400",
  errorSurface: "bg-red-500/10 border-red-500/40",
  success: "text-amber-400",
};

/**
 * Garden ships the same fixed light palette as its menu theme. It used to
 * carry `dark:` pairs following the visitor's system preference, but the order
 * pages are server-rendered against the menu theme — a `dark:` pair only
 * resolves after `next-themes` hydrates, so the checkout flashed light before
 * going dark. Like `classic` and `midnight`, the palette here is the
 * restaurant's brand surface, not dashboard chrome.
 */
const GARDEN_TOKENS: OrderThemeTokens = {
  page: "bg-emerald-50",
  surface: "bg-white",
  surfaceBorder: "border-emerald-100",
  divider: "divide-emerald-50",
  rail: "bg-emerald-200",
  text: "text-stone-800",
  heading: "text-emerald-950",
  muted: "text-stone-500",
  faint: "text-stone-500",
  accent: "text-emerald-700",
  accentBg: "bg-emerald-600",
  accentSolid: "bg-emerald-600 text-white hover:bg-emerald-700",
  destructiveSolid: "bg-red-500 text-white hover:bg-red-600",
  field: "bg-white",
  fieldBorder: "border-emerald-200",
  focusRing: "focus:ring-emerald-600",
  error: "text-red-500",
  errorSurface: "bg-red-50 border-red-100",
  success: "text-green-600",
};

const OCEAN_TOKENS: OrderThemeTokens = {
  page: "bg-sky-50",
  surface: "bg-white",
  surfaceBorder: "border-sky-100",
  divider: "divide-sky-50",
  rail: "bg-sky-200",
  text: "text-stone-800",
  heading: "text-sky-950",
  muted: "text-stone-500",
  faint: "text-stone-500",
  accent: "text-sky-700",
  accentBg: "bg-sky-600",
  accentSolid: "bg-sky-600 text-white hover:bg-sky-700",
  destructiveSolid: "bg-red-500 text-white hover:bg-red-600",
  field: "bg-white",
  fieldBorder: "border-sky-200",
  focusRing: "focus:ring-sky-600",
  error: "text-red-500",
  errorSurface: "bg-red-50 border-red-100",
  success: "text-green-600",
};

const BLOSSOM_TOKENS: OrderThemeTokens = {
  page: "bg-rose-50",
  surface: "bg-white",
  surfaceBorder: "border-rose-100",
  divider: "divide-rose-50",
  rail: "bg-rose-200",
  text: "text-stone-800",
  heading: "text-rose-950",
  muted: "text-stone-500",
  faint: "text-stone-500",
  accent: "text-rose-700",
  accentBg: "bg-rose-600",
  accentSolid: "bg-rose-600 text-white hover:bg-rose-700",
  destructiveSolid: "bg-red-500 text-white hover:bg-red-600",
  field: "bg-white",
  fieldBorder: "border-rose-200",
  focusRing: "focus:ring-rose-600",
  error: "text-red-500",
  errorSurface: "bg-red-50 border-red-100",
  success: "text-green-600",
};

const SUNSET_TOKENS: OrderThemeTokens = {
  page: "bg-amber-50",
  surface: "bg-white",
  surfaceBorder: "border-amber-100",
  divider: "divide-amber-50",
  rail: "bg-amber-200",
  text: "text-stone-800",
  heading: "text-amber-950",
  muted: "text-stone-500",
  faint: "text-stone-500",
  accent: "text-amber-700",
  accentBg: "bg-amber-600",
  accentSolid: "bg-amber-600 text-white hover:bg-amber-700",
  destructiveSolid: "bg-red-500 text-white hover:bg-red-600",
  field: "bg-white",
  fieldBorder: "border-amber-200",
  focusRing: "focus:ring-amber-600",
  error: "text-red-500",
  errorSurface: "bg-red-50 border-red-100",
  success: "text-green-600",
};

const THEME_TOKENS: Record<MenuThemeId, OrderThemeTokens> = {
  classic: CLASSIC_TOKENS,
  midnight: MIDNIGHT_TOKENS,
  garden: GARDEN_TOKENS,
  ocean: OCEAN_TOKENS,
  blossom: BLOSSOM_TOKENS,
  sunset: SUNSET_TOKENS,
};

/**
 * Resolve the token map for a menu theme. Any unknown value (a stale
 * `menu.theme` from the API, a hand-edited `localStorage` entry) falls back to
 * `classic` through `normalizeMenuTheme` rather than a local re-implemented
 * check.
 *
 * The lookup table is keyed by `MenuThemeId` and typed exhaustively, so adding a
 * seventh theme to `features/menu/themes.ts` is a compile error here until its
 * tokens exist — the alternative (`theme === "midnight" ? … : …`) silently sent
 * every non-midnight theme to the classic palette.
 */
export function orderThemeTokens(theme: MenuThemeId): OrderThemeTokens {
  return THEME_TOKENS[normalizeMenuTheme(theme)];
}

/**
 * Page shell for the order pages: paints the page background and the body text
 * colour for the restaurant's chosen theme and tags the wrapper with
 * `data-menu-theme` so any future CSS can react to it.
 *
 * It deliberately sets no `dir` — the pages own direction through
 * `languageDir(lang)`.
 */
export function OrderThemeShell({
  theme,
  children,
}: {
  theme: MenuThemeId;
  children: React.ReactNode;
}) {
  const tokens = orderThemeTokens(theme);

  return (
    <div
      data-menu-theme={theme}
      className={`min-h-dvh ${tokens.page} ${tokens.text}`}
    >
      {children}
    </div>
  );
}
