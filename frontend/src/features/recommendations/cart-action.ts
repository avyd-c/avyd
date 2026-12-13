/**
 * Cart affordance of one recommendation card (issue #221).
 *
 * The strip renders a pick as one of three actions, and the decision is pure:
 *
 * - `add`      the item is plain and available → one-tap add at its base price;
 * - `options`  the item carries option groups → the card must go through the
 *              existing option picker (`QuantityStepper` in
 *              `components/orders/CartBar.tsx`), never around it, because a
 *              required group would otherwise be silently skipped (#32);
 * - `disabled` the item cannot be added (unavailable, or the menu has ordering
 *              switched off) → the card renders a translated reason instead of
 *              a control.
 *
 * Mirrors how the menu item list decides (`QuantityStepper`: no groups → plain
 * stepper, groups → picker), so the strip and the menu can never disagree
 * about what an item needs.
 */

import type { ItemOptionGroupType } from "@/store/menu/menuSlice";
import type { RecommendationItem } from "./schemas";

/** What one recommendation card offers in its cart slot. */
export type RecommendationCartAction =
  | { kind: "add" }
  | { kind: "options"; groups: ItemOptionGroupType[] }
  | { kind: "disabled"; reason: "unavailable" | "ordering" };

/**
 * Resolve the wire picks against the painted menu.
 *
 * A pick whose item is no longer in the menu is dropped (there is nothing to
 * render for it), but an unavailable item is KEPT: its card renders the
 * translated unavailable reason instead of silently disappearing. Pure, so
 * the keep/drop decision is spec'd rather than buried in JSX.
 */
export function resolveRecommendationEntries<T extends { id: string }>(
  picks: RecommendationItem[],
  byId: Map<string, T>
): { pick: RecommendationItem; item: T }[] {
  const entries: { pick: RecommendationItem; item: T }[] = [];
  for (const pick of picks) {
    const item = byId.get(pick.itemId);
    if (item) entries.push({ pick, item });
  }
  return entries;
}

/**
 * Decide one card's cart action.
 *
 * Availability is checked before ordering on purpose: an unavailable item
 * shows «ناموجود» even on a free-plan menu, while ordering being off only
 * silences an add that would otherwise be offered. A missing item is treated
 * as unavailable so the caller never has to branch on `undefined`.
 *
 * `orderingEnabled` is `cart !== null` at the call site: `PublicMenuClient`
 * passes the cart only when the menu allows ordering.
 */
export function resolveRecommendationCartAction(
  item:
    | { available: boolean; optionGroups?: ItemOptionGroupType[] }
    | null
    | undefined,
  orderingEnabled: boolean
): RecommendationCartAction {
  if (!item || !item.available) {
    return { kind: "disabled", reason: "unavailable" };
  }
  if (!orderingEnabled) {
    return { kind: "disabled", reason: "ordering" };
  }
  const groups = item.optionGroups ?? [];
  return groups.length > 0 ? { kind: "options", groups } : { kind: "add" };
}

/**
 * The cart line a direct add writes: item identity, base price, no selections.
 * Option items never reach this path (the picker builds their line), and the
 * stored `unitPrice` is a display estimate anyway — the server reprices every
 * line at order time.
 */
export function directCartLine(item: {
  id: string;
  name: string;
  price: number;
}): { menuItemId: string; name: string; unitPrice: number } {
  return { menuItemId: item.id, name: item.name, unitPrice: item.price };
}
