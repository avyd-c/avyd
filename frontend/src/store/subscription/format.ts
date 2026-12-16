/**
 * Pure formatting helpers for the plan catalogue — no React, no axios, no i18n,
 * no store. Every page that shows a plan reads its labels from here, so
 * `/pricing` and `/dashboard/settings/billing` cannot drift apart.
 *
 * THE ONE RULE: a limit has THREE states and they must stay three.
 *   `null` → unlimited          → «نامحدود»
 *   `0`    → not in the plan    → «غیرفعال»
 *   `n`    → a hard cap of n    → «۱۰۰ مورد»
 * Collapsing `0` into `null` (or the other way round) turns a plan's promise
 * into a lie, so `isUnlimited` is `=== null` and nothing else.
 *
 * Numbers go through `libs/price` (the single place in the app that decides how
 * a number looks) rather than a second `toLocaleString` / digit map.
 */
import { formatNumber, formatPrice } from "@/libs/price";
import type {
  PlanKey,
  PlanLimitsResponse,
  PlanResponse,
} from "./subscriptionSlice";

export type LimitCounter =
  | "menus"
  | "categories"
  | "items"
  | "employees"
  | "cashRegisters";
export type LimitFeature = "orders" | "inventory" | "receipts" | "ai" | "loyalty";

/** `null` cap — there is no ceiling. */
export const UNLIMITED_LABEL = "نامحدود";
/** A `0` cap, or a boolean feature that is off: the plan does not include it. */
export const NOT_IN_PLAN_LABEL = "غیرفعال";
/** A boolean feature the plan does include. */
export const ENABLED_LABEL = "فعال";

const COUNT_UNIT = "مورد";

/** Persian digits, grouped — a thin alias so this module never formats inline. */
export function toFaDigits(value: number): string {
  return formatNumber(value);
}

/** An integer Toman amount with the « تومان» suffix (the app's money helper). */
export function formatToman(price: number): string {
  return formatPrice(price);
}

/** The terms the backend lets a buyer pick, in display order. */
export const PLAN_DURATIONS = [1, 6, 12] as const;
export type PlanDuration = (typeof PLAN_DURATIONS)[number];

/**
 * Price (Toman) for a plan over `months`, with the duration discounts the
 * catalogue advertises: 6 months = 10% off, 12 months = 20% off. Mirrors the
 * backend `durationPrice` helper so the two never disagree.
 */
export function durationPrice(monthlyPrice: number, months: number): number {
  const base = monthlyPrice * months;
  if (months === 6) return Math.round(base * 0.9);
  if (months === 12) return Math.round(base * 0.8);
  return base;
}

/**
 * The undiscounted price of `months` at the monthly rate — what the
 * struck-through figure on a discounted term shows. Never billed.
 */
export function durationBasePrice(monthlyPrice: number, months: number): number {
  return monthlyPrice * months;
}

/** The advertised discount for a term: 10% for 6 months, 20% for 12, else 0. */
export function durationDiscountPercent(months: number): number {
  if (months === 6) return 10;
  if (months === 12) return 20;
  return 0;
}

/**
 * The Persian name of a term: «ماهانه» / «۶ ماهه» / «سالانه». Anything else is
 * an old price list — it still gets a readable label instead of a number.
 */
export function durationLabel(months: number): string {
  if (months === 1) return "ماهانه";
  if (months === 6) return `${toFaDigits(6)} ماهه`;
  if (months === 12) return "سالانه";
  return `${toFaDigits(months)} ماهه`;
}

/**
 * What the price means per term, after the amount: «/ ماه» for one month, the
 * whole span for a longer term.
 */
export function durationPriceSuffix(months: number): string {
  if (months === 1) return "/ ماه";
  if (months === 6) return `برای ${toFaDigits(6)} ماه`;
  if (months === 12) return `برای ${toFaDigits(1)} سال`;
  return `برای ${durationLabel(months)}`;
}

/** Only `null` is unlimited. `0` is NOT — it means "not part of this plan". */
export function isUnlimited(limit: number | null): boolean {
  return limit === null;
}

/** The Persian label for one cap: «نامحدود» / «غیرفعال» / «۱۰۰ مورد». */
export function describeLimit(limit: number | null): string {
  if (limit === null) return UNLIMITED_LABEL;
  if (limit === 0) return NOT_IN_PLAN_LABEL;
  return `${toFaDigits(limit)} ${COUNT_UNIT}`;
}

/**
 * A 0-100 percentage for a progress bar, or `null` when there is nothing to
 * fill — an unlimited plan, or no quota at all (`limit <= 0`), and a usage
 * number that is not finite. Clamped, because over-quota usage must still be
 * a full bar and never overflow the track.
 */
export function usageRatio(used: number, limit: number | null): number | null {
  if (limit === null || !Number.isFinite(limit) || limit <= 0) return null;
  if (!Number.isFinite(used)) return null;
  const ratio = Math.round((used / limit) * 100);
  return Math.min(100, Math.max(0, ratio));
}

/** One row of the shared limits table. `key` is the wire field name. */
export interface PlanFeatureRow {
  key: string;
  label: string;
  value: string;
  allowed: boolean;
}

/**
 * The limits rows both pages render, in this fixed order — the pricing cards'
 * bullet list and the billing table read the same nine rows, so the two pages
 * can never disagree about what a plan includes.
 */
export function planFeatureRows(limits: PlanLimitsResponse): PlanFeatureRow[] {
  // `allowed` answers "is this in the plan?", so ONLY a zero allowance is a
  // refusal. `null` is unlimited — the plan allows it without a ceiling — and
  // reading it as `false` would paint پرو's rows with a grey cross while the
  // label beside them says «نامحدود».
  const counter = (key: string, label: string, limit: number | null) => ({
    key,
    label,
    value: describeLimit(limit),
    allowed: limit !== 0,
  });
  const flag = (key: string, label: string, on: boolean) => ({
    key,
    label,
    value: on ? ENABLED_LABEL : NOT_IN_PLAN_LABEL,
    allowed: on,
  });

  return [
    counter("menus", "منو", limits.menus),
    counter("categories", "دسته‌بندی", limits.categories),
    counter("items", "آیتم", limits.items),
    flag("orders", "سفارش‌دهی", limits.orders),
    flag("inventory", "انبار", limits.inventory),
    flag("receipts", "رسپی", limits.receipts),
    flag("ai", "هوش مصنوعی", limits.ai),
    flag("loyalty", "باشگاه مشتریان", limits.loyalty === true),
    counter("employees", "کارمند", limits.employees),
    counter("cashRegisters", "صندوق", limits.cashRegisters),
  ];
}

/**
 * Whether a capability flag is included in the plan. A missing snapshot is
 * treated as "allowed" so the UI stays usable while the plan loads; the
 * server is still the authority and will reject anything the UI let through.
 */
export function isFeatureAllowed(
  limits: PlanLimitsResponse | null | undefined,
  feature: LimitFeature
): boolean {
  if (!limits) return true;
  if (feature === "orders") return limits.orders === true;
  if (feature === "inventory") return limits.inventory === true;
  if (feature === "receipts") return limits.receipts === true;
  // Unknown is allowed, like the rest of the plan gate: an old snapshot that
  // predates the field must not hide the club.
  if (feature === "loyalty") return limits.loyalty !== false;
  return limits.ai === true;
}

/**
 * The plan's answer for a boolean capability, keeping «not loaded» distinct:
 * `unknown` (no snapshot yet) is never collapsed into `allowed`. A page that
 * has not resolved the plan must show a neutral note or keep the action
 * disabled instead of firing a request that can only 403.
 */
export type FeatureGate = "unknown" | "allowed" | "blocked";

export function featureGate(
  limits: PlanLimitsResponse | null | undefined,
  feature: LimitFeature
): FeatureGate {
  if (!limits) return "unknown";
  return isFeatureAllowed(limits, feature) ? "allowed" : "blocked";
}

/**
 * The cheapest active catalogue plan that satisfies `includes`, shared by the
 * feature and counter variants below so they can never drift apart.
 * `undefined` when the catalogue is not loaded (the dashboard does not fetch
 * it), `null` when no active plan includes the capability (already on the top
 * plan), otherwise the plan key.
 */
function upgradeTargetFor(
  plans: PlanResponse[] | null | undefined,
  includes: (plan: PlanResponse) => boolean
): PlanKey | null | undefined {
  if (!plans || plans.length === 0) return undefined;
  const active = plans.filter((plan) => plan.isActive);
  if (active.length === 0) return undefined;
  const cheapest = [...active]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .find(includes);
  return cheapest ? cheapest.key : null;
}

/**
 * The cheapest active catalogue plan that includes `feature`, for the
 * `requiredPlan` line of `PlanUpgradePrompt`. `undefined` when the catalogue
 * is not loaded (the dashboard does not fetch it), `null` when no active plan
 * has the capability (already on the top plan).
 */
export function upgradeTargetForFeature(
  plans: PlanResponse[] | null | undefined,
  feature: LimitFeature
): PlanKey | null | undefined {
  return upgradeTargetFor(plans, (plan) =>
    isFeatureAllowed(plan.limits, feature)
  );
}

/**
 * The counter variant of `upgradeTargetForFeature`: employees and cash
 * registers are counted capabilities, so "included" is `isCounterAllowed`
 * (a `0` cap means the plan does not include it at all; `null` is unlimited).
 */
export function upgradeTargetForCounter(
  plans: PlanResponse[] | null | undefined,
  counter: LimitCounter
): PlanKey | null | undefined {
  return upgradeTargetFor(plans, (plan) =>
    isCounterAllowed(plan.limits, counter)
  );
}

/** Whether a counted capability is part of the plan at all (`0` = not included). */
export function isCounterAllowed(
  limits: PlanLimitsResponse | null | undefined,
  counter: LimitCounter
): boolean {
  if (!limits) return true;
  return limits[counter] !== 0;
}

/**
 * Whether the owner has already used the whole allowance for a counter.
 * `null` means unlimited and can never be reached; `0` means the capability is
 * not in the plan, so any (or no) usage counts as reached.
 */
export function isLimitReached(
  limit: number | null | undefined,
  used: number
): boolean {
  if (limit === null || limit === undefined) return false;
  if (limit === 0) return true;
  if (!Number.isFinite(used)) return false;
  return used >= limit;
}

/** Convenience: may the owner create one more of this counter? */
export function canCreateCounter(
  limits: PlanLimitsResponse | null | undefined,
  counter: LimitCounter,
  used: number
): boolean {
  if (!isCounterAllowed(limits, counter)) return false;
  return !isLimitReached(limits?.[counter], used);
}

/** Back-compat alias kept for callers that ask in imperative mood. */
export const hasReachedLimit = isLimitReached;

/** Common alternative spellings, so callers and tests can read naturally. */
export const isFeatureEnabled = isFeatureAllowed;
export const hasFeature = isFeatureAllowed;
export const isCounterAvailable = isCounterAllowed;
export const canCreate = canCreateCounter;