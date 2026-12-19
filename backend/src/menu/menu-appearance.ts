/**
 * The owner-selectable appearance of a menu beyond its theme.
 *
 * `theme` picks the overall palette/layout identity; `accent` overrides its
 * signature colour and `cardStyle` picks how an item is drawn. Both extra
 * fields are nullable in storage: `null` means "the theme decides", which is
 * what every menu written before the fields existed reads as.
 */
export const MENU_ACCENTS = [
  'espresso',
  'caramel',
  'terracotta',
  'sage',
  'sky',
  'plum',
  'saffron',
  'rose',
] as const;

export type MenuAccentId = (typeof MENU_ACCENTS)[number];

export const MENU_CARD_STYLES = ['list', 'grid', 'compact'] as const;

export type MenuCardStyleId = (typeof MENU_CARD_STYLES)[number];

/**
 * The "follow the theme" sentinel accepted on writes.
 *
 * Responses always carry `null` for that state; the literal only exists so a
 * client can CLEAR a stored override (there is no null in a multipart body,
 * and an omitted field means "keep the stored value").
 */
export const MENU_APPEARANCE_AUTO = 'auto';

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

export function isMenuAccent(value: unknown): value is MenuAccentId {
  return (
    typeof value === 'string' &&
    (MENU_ACCENTS as readonly string[]).includes(value)
  );
}

export function isMenuCardStyle(value: unknown): value is MenuCardStyleId {
  return (
    typeof value === 'string' &&
    (MENU_CARD_STYLES as readonly string[]).includes(value)
  );
}
