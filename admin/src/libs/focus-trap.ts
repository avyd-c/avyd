/**
 * Focus management for the admin mobile drawer. The DOM half lives at the
 * call site (Sidebar): it collects the focusable elements inside the drawer
 * and moves focus to the index returned here, so the decision stays testable
 * without a DOM.
 */

/** Selector for the elements that can receive Tab focus inside a container. */
export const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea, input:not([type="hidden"]), select, [tabindex]:not([tabindex="-1"])';

/** Id of the header hamburger; the drawer returns focus to it on close. */
export const MOBILE_MENU_TRIGGER_ID = "admin-mobile-menu-trigger";

export interface TabTrapInput {
  /** Number of focusable elements inside the container. */
  count: number;
  /** Index of the currently focused element, or -1 when focus is outside. */
  activeIndex: number;
  shiftKey: boolean;
}

/**
 * Where Tab should land when the default move would leave the container.
 *
 * Returns the index to focus, or `null` when the browser's default move stays
 * inside (or there is nothing to focus). Focus outside the container is pulled
 * back to the matching edge.
 */
export function trapTabIndex({
  count,
  activeIndex,
  shiftKey,
}: TabTrapInput): number | null {
  if (count <= 0) return null;
  if (activeIndex < 0 || activeIndex >= count) return shiftKey ? count - 1 : 0;
  if (shiftKey) return activeIndex === 0 ? count - 1 : null;
  return activeIndex === count - 1 ? 0 : null;
}
