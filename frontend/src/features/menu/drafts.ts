/**
 * Draft recovery for the menu creation wizard (issue #104).
 *
 * Submitting wizard step 1 creates the menu row on the server immediately, so
 * abandoning the wizard leaves a menu with no category and no item behind —
 * and that empty menu still consumes one slot of the plan's menu quota. These
 * helpers are the one place that decides what counts as an unfinished draft
 * and whether leaving the wizard would lose work, so the create page and its
 * tests read the same functions.
 */

/** The two content counts every menu row carries (list row or full tree). */
export interface MenuContentCounts {
  categoriesCount?: number | null;
  itemsCount?: number | null;
}

/** The part of a full menu tree this module needs: categories with items. */
export interface MenuTreeLike {
  categories: readonly { items: readonly unknown[] }[];
}

/**
 * An unfinished draft: the menu holds no category AND no item.
 *
 * Strict `=== 0` on both counts on purpose. A missing or `null` count means
 * "unknown", and an unknown menu must never be offered for deletion as if it
 * were empty.
 */
export function isDraftMenu(
  menu: MenuContentCounts | null | undefined
): boolean {
  if (!menu) return false;
  return menu.categoriesCount === 0 && menu.itemsCount === 0;
}

/**
 * Content counts of a full menu tree, read from its live rows (never from the
 * server's cached count fields, which an in-wizard edit may not have refreshed
 * yet). `null` for a missing menu, so `isDraftMenu` stays false instead of
 * reading "no menu" as "empty draft".
 */
export function menuTreeCounts(
  menu: MenuTreeLike | null | undefined
): MenuContentCounts | null {
  if (!menu) return null;
  return {
    categoriesCount: menu.categories.length,
    itemsCount: menu.categories.reduce(
      (sum, category) => sum + category.items.length,
      0
    ),
  };
}

/** The draft rows of a menu list, keeping the list's order. */
export function draftMenus<T extends MenuContentCounts>(
  menus: readonly T[] | null | undefined
): T[] {
  const list: readonly T[] = menus ?? [];
  return list.filter(isDraftMenu);
}

/**
 * Whether leaving the wizard now would lose work: the step-1 form has unsaved
 * input, or the menu created by the step-1 submit is still an unfinished draft
 * (no category, no item). A menu that has gained content is no longer a draft
 * and is not reported as unsaved.
 */
export function hasUnsavedWizardWork({
  formDirty,
  draftMenu,
}: {
  formDirty: boolean;
  draftMenu: boolean;
}): boolean {
  return formDirty || draftMenu;
}
