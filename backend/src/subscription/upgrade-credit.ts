/** Milliseconds in one day: the unit the prorated credit is expressed in. */
export const DAY_MS = 86_400_000;

export interface UpgradeCreditInput {
  /** Toman actually paid for the current period. */
  pricePaid: number;
  /** Start of the current paid period (its completed subscription row). */
  startDate: Date;
  /** End of the current paid period. */
  endDate: Date;
  /** The instant the upgrade is bought. */
  now: Date;
}

/**
 * The unused share of the current paid period, in Toman, rounded **up** so a
 * fraction of a day is never lost to the owner.
 *
 * `pricePaid / daysInPeriod` is the daily rate of the current term and
 * `remainingDays` is what is left of it. The remainder is clamped to the
 * period (a `now` before `startDate` cannot credit more than was paid) and the
 * result is `0` once the term has ended - the grace window keeps access, not
 * value. Pure on purpose: the purchase flow and its spec both read this one
 * formula.
 */
export function calculateUpgradeCredit(input: UpgradeCreditInput): number {
  const { pricePaid, startDate, endDate, now } = input;
  const periodMs = endDate.getTime() - startDate.getTime();
  if (pricePaid <= 0 || periodMs <= 0) return 0;

  const remainingMs = Math.min(
    Math.max(0, endDate.getTime() - now.getTime()),
    periodMs,
  );
  if (remainingMs === 0) return 0;

  const daysInPeriod = periodMs / DAY_MS;
  const remainingDays = remainingMs / DAY_MS;
  // Float division can land a hair above `pricePaid` (e.g. 1000/30*30 =
  // 1000.0000000000001) and `ceil` would then hand out one Toman more than was
  // ever paid. The clamp is the ceiling of the credit, not a rounding choice.
  return Math.min(
    pricePaid,
    Math.ceil((pricePaid / daysInPeriod) * remainingDays),
  );
}
