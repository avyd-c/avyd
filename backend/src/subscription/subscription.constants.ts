/**
 * Subscription lifecycle vocabulary.
 *
 * The PostgreSQL enum is the storage authority; this list stays in TypeScript
 * because specs and callers branch on "is this terminal?" without importing
 * the generated client. `pending → completed` is the purchase flow; `failed`
 * is not a closed ledger state, but a callback can no longer activate it (it
 * gets a 409) — the owner must start a new payment; `expired` closes every
 * prior record when a new payment completes so exactly one subscription is
 * live; `cancelled` survives only on historical rows (the owner-cancel route
 * was removed with the manual-renewal lifecycle).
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
 * `user_subscriptions` rows, which are still charged at the plain monthly rate
 * when such a term is renewed. The purchase DTO, the service guard and the
 * duration seeder all read this list, so adding a term here is the only way
 * one becomes purchasable.
 */
export const SUBSCRIPTION_DURATION_MONTHS = [1, 6, 12] as const;
export type SubscriptionDurationMonths =
  (typeof SUBSCRIPTION_DURATION_MONTHS)[number];

/**
 * How long a pending purchase may hold its reserved discount use and its claim
 * on the current term's upgrade credit.
 *
 * A pending row is written before the gateway redirect and only `verify` moves
 * it afterwards, so a buyer who abandons the payment page would otherwise hold
 * both forever. One hour matches the pending-order default
 * (`User.pendingOrderTtlMinutes`) and outlives any realistic payment page
 * visit. The expiry sweep and the upgrade-credit claimant both read this
 * constant (through `pendingSubscriptionCutoff`), so they can never disagree
 * about what counts as stale.
 */
export const PENDING_SUBSCRIPTION_EXPIRY_MINUTES = 60;

/**
 * The age boundary of a pending purchase at `now`: a row created before it is
 * stale, a row created at or after it is still live.
 */
export function pendingSubscriptionCutoff(now: Date = new Date()): Date {
  return new Date(now.getTime() - PENDING_SUBSCRIPTION_EXPIRY_MINUTES * 60_000);
}

/**
 * Days of paid access that survive `subscriptionEndDate`.
 *
 * Renewal is a manual payment (there is no card-on-file in this market), so an
 * owner whose term ends must still be able to open the app and pay: the plan
 * keeps resolving for three days after the end date and only then falls back
 * to رایگان. This is access, not value - the upgrade credit never extends into
 * the grace window.
 */
export const SUBSCRIPTION_GRACE_DAYS = 3;

/**
 * Price (Toman) for a plan over `months`, with the duration discounts the
 * catalogue advertises: 6 months = 10% off, 12 months = 20% off. Every other
 * duration is charged at the plain monthly rate — including the retired
 * 3-month term, which is no longer sold (history only; renewal is the
 * purchase route), and a 0-month request, which is worth nothing. Both
 * the seeder (duration rows) and the purchase flow (amount charged) must use
 * this so the two never disagree.
 */
export function durationPrice(monthlyPrice: number, months: number): number {
  const base = monthlyPrice * months;
  if (months === 6) return Math.round(base * 0.9);
  if (months === 12) return Math.round(base * 0.8);
  return base;
}
