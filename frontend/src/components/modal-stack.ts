/**
 * Ordering rules for stacked modals (issue #109).
 *
 * Every open `Modal` registers its id here, oldest first. The last entry is
 * the topmost dialog: only it reacts to Escape, backdrop clicks and the Tab
 * trap. Closing it removes the entry and reveals the one underneath, so a
 * second Escape closes the next dialog instead of closing two at once.
 *
 * The functions are pure array transforms so the ordering is unit-testable
 * without a DOM.
 */

/** Register an open modal; the newest entry is the topmost one. */
export function pushModal(stack: readonly string[], id: string): string[] {
  if (stack.includes(id)) return [...stack];
  return [...stack, id];
}

/** Unregister a closed modal; the entry underneath (if any) becomes topmost. */
export function removeModal(stack: readonly string[], id: string): string[] {
  return stack.filter((entry) => entry !== id);
}

/** True only for the modal that owns Escape/backdrop/Tab right now. */
export function isTopModal(stack: readonly string[], id: string): boolean {
  return stack.length > 0 && stack[stack.length - 1] === id;
}
