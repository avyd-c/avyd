/**
 * Pure decisions behind the appearance editors (the wizard's appearance step,
 * the theme field and the two compact pickers on the menu edit page).
 *
 * The catalogs and the resolver live in `features/menu/appearance.ts` /
 * `themes.ts`; this file only holds the editing state on top of them: what a
 * loaded menu means, whether a selection moved, what goes on the wire, and the
 * labels a summary prints. No React, no Redux, no axios.
 */
import {
  MENU_THEME_OPTIONS,
  normalizeMenuTheme,
  type MenuThemeId,
} from "@/features/menu/themes";
import {
  MENU_APPEARANCE_AUTO,
  menuAccentMeta,
  menuCardStyleMeta,
  normalizeMenuAccent,
  normalizeMenuCardStyle,
  resolveMenuAppearance,
  type MenuAccentId,
  type MenuCardStyleId,
} from "@/features/menu/appearance";
import type { updateMenuValues } from "@/features/menu/schemas";

/**
 * What the appearance editor holds.
 *
 * `accent`/`cardStyle` stay `null` while the menu follows the theme's default
 * (exactly how the wire spells "no override"); picking one stores it
 * explicitly. The pickers display the resolved value, never the raw one.
 */
export interface AppearanceSelection {
  theme: MenuThemeId;
  accent: MenuAccentId | null;
  cardStyle: MenuCardStyleId | null;
}

/** The selection a loaded menu carries, with unknown values read as "theme decides". */
export function appearanceFromMenu(
  menu:
    | { theme?: unknown; accent?: unknown; cardStyle?: unknown }
    | null
    | undefined
): AppearanceSelection {
  return {
    theme: normalizeMenuTheme(menu?.theme),
    accent: normalizeMenuAccent(menu?.accent),
    cardStyle: normalizeMenuCardStyle(menu?.cardStyle),
  };
}

/** The accent the preview paints with: an explicit pick, else the theme's default. */
export function resolvedAccentOf(selection: {
  theme?: unknown;
  accent?: unknown;
}): MenuAccentId {
  return resolveMenuAppearance({
    theme: selection.theme,
    accent: selection.accent,
  }).accent;
}

/** {@link resolvedAccentOf} for the item-card style. */
export function resolvedCardStyleOf(selection: {
  theme?: unknown;
  cardStyle?: unknown;
}): MenuCardStyleId {
  return resolveMenuAppearance({
    theme: selection.theme,
    cardStyle: selection.cardStyle,
  }).cardStyle;
}

/**
 * Does this selection differ from the menu it was loaded from?
 *
 * Both selections come from `appearanceFromMenu` (or the same normalization),
 * so `null`, `""` and an unknown id already read as "theme decides" and never
 * count as an edit on their own.
 */
export function appearanceChanged(
  next: AppearanceSelection,
  base: AppearanceSelection
): boolean {
  return (
    next.theme !== base.theme ||
    next.accent !== base.accent ||
    next.cardStyle !== base.cardStyle
  );
}

/**
 * The `POST /menu/update` body for an appearance change.
 *
 * Every field travels: `theme` because the step exists to change it, and
 * `accent`/`cardStyle` as either the explicit id or the `auto` sentinel
 * ("follow the theme", stored as null). Omitting them would keep a stored
 * override the owner just reset in the UI, so the preview and the storefront
 * would disagree after a theme change.
 *
 * `translations` is required by the client form schema (it has a zod default)
 * but deliberately absent here: the wire field is optional, and echoing the
 * current rows back just to satisfy the type could replace a fresh copy with a
 * stale one. `objectToFormData` drops `undefined`, so the assertion only
 * bridges the form schema's defaulted output to the thunk's argument type.
 */
export function appearanceUpdatePayload(
  id: string,
  selection: AppearanceSelection
): updateMenuValues {
  return {
    id,
    theme: selection.theme,
    accent: selection.accent ?? MENU_APPEARANCE_AUTO,
    cardStyle: selection.cardStyle ?? MENU_APPEARANCE_AUTO,
  } as unknown as updateMenuValues;
}

export interface AppearanceSummary {
  theme: MenuThemeId;
  accent: MenuAccentId;
  cardStyle: MenuCardStyleId;
  themeLabel: string;
  accentLabel: string;
  cardStyleLabel: string;
  accentOverridden: boolean;
  cardStyleOverridden: boolean;
}

/** Resolved ids plus the Persian labels the review step and previews print. */
export function appearanceSummary(input: {
  theme?: unknown;
  accent?: unknown;
  cardStyle?: unknown;
}): AppearanceSummary {
  const resolved = resolveMenuAppearance(input);
  return {
    theme: resolved.theme,
    accent: resolved.accent,
    cardStyle: resolved.cardStyle,
    themeLabel:
      MENU_THEME_OPTIONS.find((option) => option.id === resolved.theme)?.label ??
      resolved.theme,
    accentLabel: menuAccentMeta(resolved.accent).label,
    cardStyleLabel: menuCardStyleMeta(resolved.cardStyle).label,
    accentOverridden: resolved.accentOverridden,
    cardStyleOverridden: resolved.cardStyleOverridden,
  };
}

/**
 * `#rrggbb` (or an existing `#rrggbbaa`) with a new alpha byte.
 *
 * The previews paint a translucent accent tint over the theme surface and only
 * have inline styles to do it with, so the alpha is encoded in the hex itself.
 * Anything that is not a hex colour is returned unchanged rather than guessed.
 */
export function withAlpha(hex: string, alpha: number): string {
  const match = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/i.exec(hex.trim());
  if (!match) return hex;
  const clamped = Math.min(1, Math.max(0, alpha));
  const byte = Math.round(clamped * 255)
    .toString(16)
    .padStart(2, "0");
  return `#${match[1]}${byte}`;
}

/** A menu entry exactly as the appearance preview prints it. */
export interface MenuPreviewItem {
  name: string;
  price: number;
  description?: string;
}

const FALLBACK_ITEMS: MenuPreviewItem[] = [
  { name: "کاپوچینو", price: 85000, description: "اسپرسو با شیر بخارپز" },
  { name: "لاته", price: 95000, description: "شیر مخملی و اسپرسو" },
];

/**
 * The (at most two) items the preview paints.
 *
 * Real items win whenever the category has at least one; the samples exist
 * only so an empty category still shows a menu card. Concatenating the samples
 * with the real list before slicing (the old behaviour) previewed a one-item
 * category as the real item plus an invented «کاپوچینو», which the review step
 * then presented as what the customer would see.
 */
export function previewItemsFor(
  items?: MenuPreviewItem[] | null
): MenuPreviewItem[] {
  return items?.length ? items.slice(0, 2) : FALLBACK_ITEMS.slice();
}
