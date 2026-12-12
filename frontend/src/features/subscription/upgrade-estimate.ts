/**
 * The subscription lifecycle and the prorated upgrade estimate.
 *
 * The credit formula mirrors `backend/src/subscription/upgrade-credit.ts`
 * EXACTLY: the same millisecond day, the same remaining-days clamp and the same
 * round-up. The server amount is authoritative — this module only powers the
 * «برآورد» label and the renew/upgrade affordances, so it must never disagree
 * with the backend about the rule (a display drift would show the owner a
 * number the gateway then contradicts).
 *
 * No React, no axios, no store: pure helpers only, so `npm test` covers them
 * without a DOM (see CONVENTIONS-frontend.md).
 */
import type { PlanSubscriptionResponse } from "@/store/subscription/subscriptionSlice";

/** Milliseconds in one day: the unit the prorated credit is expressed in. */
export const DAY_MS = 86_400_000;

/**
 * Days of paid access that survive `endDate`. Mirrors the backend
 * `SUBSCRIPTION_GRACE_DAYS`: renewal is manual, so the owner keeps the plan for
 * three days after expiry to open the app and pay. This is access, not value.
 */
export const GRACE_DAYS = 3;
export const GRACE_MS = GRACE_DAYS * DAY_MS;

export type SubscriptionPhase = "none" | "active" | "grace" | "expired";

/**
 * Where an `endDate` sits in the lifecycle:
 *   `none`    → no end date (free plan or an admin-assigned plan),
 *   `active`  → the paid period is still running,
 *   `grace`   → ended, but inside the 3-day access window (exactly at the
 *               boundary counts as grace, matching the backend's `<` cutoff),
 *   `expired` → past the grace window; the server now resolves the free plan.
 */
export function subscriptionPhase(
  endDate: string | Date | null | undefined,
  now: Date = new Date()
): SubscriptionPhase {
  if (!endDate) return "none";
  const end = endDate instanceof Date ? endDate : new Date(endDate);
  const endMs = end.getTime();
  if (Number.isNaN(endMs)) return "none";
  if (now.getTime() < endMs) return "active";
  if (now.getTime() <= endMs + GRACE_MS) return "grace";
  return "expired";
}

/** The plan still applies (paid period or its grace window). */
export function hasSubscriptionAccess(phase: SubscriptionPhase): boolean {
  return phase === "active" || phase === "grace";
}

export interface UpgradeCreditInput {
  /** Toman actually paid for the current period. */
  pricePaid: number;
  /** Start of the current paid period. */
  startDate: Date;
  /** End of the current paid period. */
  endDate: Date;
  /** The instant the upgrade is estimated. */
  now: Date;
}

/**
 * The unused share of the current paid period, in Toman, rounded **up** so a
 * fraction of a day is never lost to the owner. Verbatim copy of the backend
 * formula: `pricePaid / daysInPeriod * remainingDays`, clamped to the period
 * and to zero once the term has ended (the grace window keeps access, not
 * value).
 */
export function calculateUpgradeCredit(input: UpgradeCreditInput): number {
  const { pricePaid, startDate, endDate, now } = input;
  const periodMs = endDate.getTime() - startDate.getTime();
  if (pricePaid <= 0 || periodMs <= 0) return 0;

  const remainingMs = Math.min(
    Math.max(0, endDate.getTime() - now.getTime()),
    periodMs
  );
  if (remainingMs === 0) return 0;

  const daysInPeriod = periodMs / DAY_MS;
  const remainingDays = remainingMs / DAY_MS;
  return Math.min(pricePaid, Math.ceil((pricePaid / daysInPeriod) * remainingDays));
}

/** The current term as `GET /subscription/me` reports it. */
export type SubscriptionTerm = Pick<
  PlanSubscriptionResponse,
  "startDate" | "endDate" | "pricePaid"
>;

export interface UpgradeEstimateInput {
  /** The target plan's price for the chosen term (`durationPrice`). */
  basePrice: number;
  /** The owner's current term; null/undefined when there is none. */
  subscription: SubscriptionTerm | null | undefined;
  now?: Date;
}

export interface UpgradeEstimate {
  phase: SubscriptionPhase;
  credit: number;
  /** What is left to charge after the credit, never negative. */
  payable: number;
}

/**
 * The estimate shown next to a higher plan's price. Same inputs as the server
 * would read (the term's paid amount and its start/end), same credit rule, and
 * the payable floored at zero: a credit larger than the new price means
 * nothing to pay, never a negative amount.
 */
export function estimateUpgrade({
  basePrice,
  subscription,
  now = new Date(),
}: UpgradeEstimateInput): UpgradeEstimate {
  const phase = subscriptionPhase(subscription?.endDate, now);
  const startDate = subscription?.startDate
    ? new Date(subscription.startDate)
    : null;
  const endDate = subscription?.endDate
    ? new Date(subscription.endDate)
    : null;
  const pricePaid = subscription?.pricePaid ?? 0;

  const credit =
    startDate &&
    endDate &&
    !Number.isNaN(startDate.getTime()) &&
    !Number.isNaN(endDate.getTime())
      ? calculateUpgradeCredit({ pricePaid, startDate, endDate, now })
      : 0;

  return { phase, credit, payable: Math.max(0, basePrice - credit) };
}

export type PlanRelation = "current" | "upgrade" | "downgrade";

/**
 * A catalogue plan against the owner's plan, ranked by `sortOrder` (the only
 * ranking the backend trusts). Unknown current plan → every plan is a possible
 * upgrade, never a downgrade.
 */
export function planRelation(
  planSortOrder: number,
  currentSortOrder: number | null | undefined
): PlanRelation {
  if (currentSortOrder === null || currentSortOrder === undefined) {
    return "upgrade";
  }
  if (planSortOrder === currentSortOrder) return "current";
  return planSortOrder > currentSortOrder ? "upgrade" : "downgrade";
}

/** The subset of a purchase result the redirect decision needs. */
export interface PurchaseLike {
  amount?: number | null;
  paymentUrl?: string | null;
}

export type PurchaseOutcome =
  | { action: "redirect"; url: string }
  | { action: "activated" }
  | { action: "missing-link" };

/**
 * What to do with a `POST /subscription/purchase` result.
 *
 * A credited upgrade can be fully covered, and the backend then activates the
 * term with no gateway call: `amount: 0` and an empty `paymentUrl`. Redirecting
 * to the empty URL would be a broken page, so that case is «activated»; a
 * positive amount without a URL is a real failure.
 */
export function purchaseOutcome(
  purchase: PurchaseLike | null | undefined
): PurchaseOutcome {
  const url = purchase?.paymentUrl?.trim();
  if (url) return { action: "redirect", url };
  if (purchase?.amount === 0) return { action: "activated" };
  return { action: "missing-link" };
}
