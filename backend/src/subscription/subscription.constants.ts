/**
 * Subscription lifecycle vocabulary.
 *
 * The PostgreSQL enum is the storage authority; this list stays in TypeScript
 * because specs and callers branch on "is this terminal?" without importing
 * the generated client. `pending → completed` is the purchase flow; `failed`
 * is not a closed ledger state, but a callback can no longer activate it (it
 * gets a 409) — the owner must start a new payment; `expired` closes every
 * prior record when a new payment completes so exactly one subscription is
 * live; `cancelled` is the owner giving up the live one.
 */
export const SUBSCRIPTION_STATUSES = [
  'pending',
  'completed',
  'failed',
  'expired',
  'cancelled',
] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

/** Statuses whose record will never transition again. */
export const SUBSCRIPTION_TERMINAL_STATUSES: readonly SubscriptionStatus[] = [
  'completed',
  'expired',
  'cancelled',
];

/**
 * The terms the catalogue sells, in months, in display order.
 *
 * 3 months was withdrawn from the catalogue; it survives only on historical
 * `user_subscriptions` rows, which `renew()` keeps extending at the plain
 * monthly rate. The purchase DTO, the service guard and the duration seeder all
 * read this list, so adding a term here is the only way one becomes
 * purchasable.
 */
export const SUBSCRIPTION_DURATION_MONTHS = [1, 6, 12] as const;
export type SubscriptionDurationMonths =
  (typeof SUBSCRIPTION_DURATION_MONTHS)[number];

/**
 * Price (Toman) for a plan over `months`, with the duration discounts the
 * catalogue advertises: 6 months = 10% off, 12 months = 20% off. Every other
 * duration is charged at the plain monthly rate — including the retired
 * 3-month term, which is no longer sold but can still be renewed from a
 * historical subscription, and a 0-month request, which is worth nothing. Both
 * the seeder (duration rows) and the purchase flow (amount charged) must use
 * this so the two never disagree.
 */
export function durationPrice(monthlyPrice: number, months: number): number {
  const base = monthlyPrice * months;
  if (months === 6) return Math.round(base * 0.9);
  if (months === 12) return Math.round(base * 0.8);
  return base;
}
