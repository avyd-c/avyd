/**
 * Pure keyboard/selection state for `MultiSelectInput`. The component owns the
 * DOM; this file owns the arithmetic so the WAI-ARIA combobox behaviour can be
 * tested without a DOM (admin tests are pure helpers/stores only).
 */

/** No option is highlighted. */
export const NO_ACTIVE_OPTION = -1;

export type ActiveIndexAction =
  | { type: "open"; count: number; start?: number }
  | { type: "close" }
  | { type: "next"; count: number }
  | { type: "previous"; count: number }
  | { type: "first"; count: number }
  | { type: "last"; count: number }
  | { type: "set"; index: number; count: number };

/**
 * Index of the option that `aria-activedescendant` points at.
 *
 * `open` prefers an explicit `start` (the first selected option), keeps a still
 * valid highlight, and otherwise starts at the top. `next`/`previous` wrap and
 * treat "nothing highlighted" as "enter the list from the matching edge".
 */
export function activeIndexReducer(
  activeIndex: number,
  action: ActiveIndexAction,
): number {
  switch (action.type) {
    case "close":
      return NO_ACTIVE_OPTION;
    case "open": {
      if (action.count <= 0) return NO_ACTIVE_OPTION;
      if (
        action.start !== undefined &&
        action.start >= 0 &&
        action.start < action.count
      ) {
        return action.start;
      }
      if (activeIndex >= 0 && activeIndex < action.count) return activeIndex;
      return 0;
    }
    case "next":
      if (action.count <= 0) return NO_ACTIVE_OPTION;
      return activeIndex < 0 || activeIndex >= action.count - 1
        ? 0
        : activeIndex + 1;
    case "previous":
      if (action.count <= 0) return NO_ACTIVE_OPTION;
      return activeIndex <= 0 ? action.count - 1 : activeIndex - 1;
    case "first":
      return action.count > 0 ? 0 : NO_ACTIVE_OPTION;
    case "last":
      return action.count > 0 ? action.count - 1 : NO_ACTIVE_OPTION;
    case "set":
      return action.index >= 0 && action.index < action.count
        ? action.index
        : activeIndex;
    default:
      return activeIndex;
  }
}

/** Add `value` when absent, remove it when present. Never mutates `values`. */
export function toggleSelectedValue(
  values: readonly string[],
  value: string,
): string[] {
  return values.includes(value)
    ? values.filter((item) => item !== value)
    : [...values, value];
}
