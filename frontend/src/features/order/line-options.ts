import type { ItemOptionGroupType } from "@/store/menu/menuSlice";

/**
 * One single-select pick on an order line. The names must match the item's
 * stored group/option exactly; the server resolves the priceDelta, so the
 * client never sends money for a pick.
 */
export interface LineSelection {
  groupName: string;
  optionName: string;
}

/** The backend's `ArrayMaxSize(10)` on one line's picks. */
export const MAX_LINE_SELECTIONS = 10;

/**
 * Canonical form of a line's picks: trimmed, blank entries dropped, at most
 * one pick per group (the first one wins) and sorted by group then option.
 * Mirrors the server's merge key, so two taps with the same picks in a
 * different order still name one line.
 */
export function normalizeLineSelections(
  selections: LineSelection[] | null | undefined
): LineSelection[] {
  if (!Array.isArray(selections)) return [];
  const seen = new Set<string>();
  const out: LineSelection[] = [];
  for (const selection of selections) {
    const groupName =
      typeof selection?.groupName === "string" ? selection.groupName.trim() : "";
    const optionName =
      typeof selection?.optionName === "string" ? selection.optionName.trim() : "";
    if (!groupName || !optionName || seen.has(groupName)) continue;
    seen.add(groupName);
    out.push({ groupName, optionName });
  }
  return out.sort((a, b) =>
    a.groupName < b.groupName
      ? -1
      : a.groupName > b.groupName
        ? 1
        : a.optionName < b.optionName
          ? -1
          : a.optionName > b.optionName
            ? 1
            : 0
  );
}

/** Identity of an order line: the item plus its canonical picks. */
export function orderLineKey(
  menuItemId: string,
  selections: LineSelection[] | null | undefined
): string {
  const normalized = normalizeLineSelections(selections);
  return `${menuItemId}::${normalized
    .map((s) => `${s.groupName}=${s.optionName}`)
    .join("|")}`;
}

/** Display text of a line's picks: «گروه: گزینه · گروه: گزینه». */
export function selectionsLabel(
  selections: LineSelection[] | null | undefined
): string {
  return normalizeLineSelections(selections)
    .map((s) => `${s.groupName}: ${s.optionName}`)
    .join(" · ");
}

/**
 * The picks implied by a group→option picker state, in group order. A stale
 * pick (group or option no longer on the item) is dropped, never sent.
 */
export function selectionsFromPicks(
  groups: ItemOptionGroupType[] | undefined,
  picks: Record<string, string> | null | undefined
): LineSelection[] {
  if (!groups || !picks) return [];
  const out: LineSelection[] = [];
  for (const group of groups) {
    const optionName = picks[group.name];
    if (optionName && group.options.some((o) => o.name === optionName)) {
      out.push({ groupName: group.name, optionName });
    }
  }
  return out;
}

/** Σ priceDelta of the picked options; unknown picks contribute 0. */
export function selectionsPriceDelta(
  groups: ItemOptionGroupType[] | undefined,
  selections: LineSelection[] | null | undefined
): number {
  if (!groups) return 0;
  let sum = 0;
  for (const selection of normalizeLineSelections(selections)) {
    const option = groups
      .find((g) => g.name === selection.groupName)
      ?.options.find((o) => o.name === selection.optionName);
    sum += option?.priceDelta ?? 0;
  }
  return sum;
}

/** Estimated unit price for display: base price plus the picks' deltas. */
export function lineUnitPrice(
  basePrice: number,
  groups: ItemOptionGroupType[] | undefined,
  selections: LineSelection[] | null | undefined
): number {
  const base = Number.isFinite(basePrice) ? basePrice : 0;
  return base + selectionsPriceDelta(groups, selections);
}

/**
 * The backend's own option rules, checked before the request so a 400 is not
 * the first feedback. Returns a Persian, display-ready message or null.
 *
 * - at most one pick per group (duplicates in the raw input are rejected);
 * - at most 10 picks per line;
 * - when the item's groups are known, every pick must name a real
 *   group/option and every required group must have exactly one pick.
 *
 * `groups === undefined` means "the caller does not know the item": only the
 * structural rules are enforced and the picks pass through untouched.
 */
export function validateLineSelections(
  groups: ItemOptionGroupType[] | undefined,
  selections: LineSelection[] | null | undefined
): string | null {
  const raw = Array.isArray(selections) ? selections : [];
  const rawGroups = raw
    .map((s) => (typeof s?.groupName === "string" ? s.groupName.trim() : ""))
    .filter((name) => name !== "");
  if (new Set(rawGroups).size !== rawGroups.length) {
    return "برای هر گروه فقط یک گزینه مجاز است.";
  }
  const normalized = normalizeLineSelections(raw);
  if (normalized.length > MAX_LINE_SELECTIONS) {
    return "حداکثر ۱۰ گزینه برای هر آیتم مجاز است.";
  }
  if (groups === undefined) return null;
  const picked = new Set<string>();
  for (const selection of normalized) {
    picked.add(selection.groupName);
    const group = groups.find((g) => g.name === selection.groupName);
    if (!group || !group.options.some((o) => o.name === selection.optionName)) {
      return "گزینهٔ انتخاب‌شده معتبر نیست.";
    }
  }
  for (const group of groups) {
    if (group.required && !picked.has(group.name)) {
      return `انتخاب «${group.name}» الزامی است.`;
    }
  }
  return null;
}
