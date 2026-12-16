/**
 * Elapsed-time rules for the kitchen display (#203).
 *
 * Elapsed is measured on the SERVER clock from `OrderStatusEntry.at` rows,
 * never from a client timestamp: the kitchen tablet's clock may be wrong or
 * manually changed, and a display that trusted it would show a negative or
 * frozen prep timer. The response carries the server time it was computed at,
 * so the client only ever renders what the server decided.
 */

/** The only order statuses a kitchen queue shows, in lifecycle order. */
export const KITCHEN_ORDER_STATUSES = [
  'confirmed',
  'preparing',
  'ready',
] as const;

export type KitchenOrderStatus = (typeof KITCHEN_ORDER_STATUSES)[number];

export function isKitchenOrderStatus(
  value: unknown,
): value is KitchenOrderStatus {
  return (
    typeof value === 'string' &&
    (KITCHEN_ORDER_STATUSES as readonly string[]).includes(value)
  );
}

/** One status-history row, narrowed to what the timing rule reads. */
export interface StatusEntryLike {
  to: string;
  at: Date;
}

/**
 * When the kitchen received this order: the `at` of the EARLIEST history entry
 * that moved it into a kitchen status (normally `pending → confirmed`).
 *
 * Deliberately the earliest, not the latest: the prep timer runs from the
 * moment the ticket reached the kitchen, so an order confirmed 7 minutes ago
 * still reads ~7 minutes after it moved on to preparing or ready. Entries
 * outside the kitchen statuses (`pending`, `served`, `cancelled`, …) never
 * start the clock.
 *
 * `createdAt` is the fallback for a row with no usable history (legacy data),
 * so the timer is always defined. Unreadable timestamps are skipped.
 */
export function kitchenEnteredAt(
  history: readonly StatusEntryLike[],
  createdAt: Date,
): Date {
  let earliest: Date | undefined;
  for (const entry of history) {
    if (!isKitchenOrderStatus(entry.to)) continue;
    const at = entry.at;
    if (!(at instanceof Date) || Number.isNaN(at.getTime())) continue;
    if (!earliest || at.getTime() < earliest.getTime()) earliest = at;
  }
  return earliest ?? createdAt;
}

/**
 * Whole seconds between the kitchen entry and `now`, never negative and never
 * NaN: a clock that moved back or an unreadable entry reads as zero, not as a
 * broken timer.
 */
export function kitchenElapsedSeconds(enteredAt: Date, now: Date): number {
  const seconds = Math.floor((now.getTime() - enteredAt.getTime()) / 1000);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
}
