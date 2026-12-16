/**
 * Plan-aware dashboard navigation.
 *
 * ONE policy for every surface (sidebar, mobile tab bar, home quick links /
 * assistant spotlight, the «بیشتر» page): an entry whose destination is not
 * included in the current plan is **hidden**. A hidden link can never lead the
 * owner to a locked page, and the pages that stay reachable already explain
 * themselves with `PlanUpgradePrompt`.
 *
 * The plan snapshot is loaded once by the dashboard guard (`hooks/Auth`), so
 * this module only reads it from the store at the call site.
 *
 * THE UNKNOWN RULE: no snapshot yet (the request is in flight, or an employee
 * session that has no plan at all) means VISIBLE, never locked. A paid owner
 * must not see entries disappear while the snapshot loads, and a lock must
 * never flash on a plan that turns out to include the feature. The server is
 * still the authority either way.
 *
 * Counters use `isCounterAllowed` (a `0` cap means "not in the plan"); a
 * positive or unlimited cap is included even when the usage ceiling has been
 * reached, because that state is the page's own upgrade prompt, not a nav
 * decision.
 */
import type { PlanLimitsResponse } from "@/store/subscription/subscriptionSlice";
import {
  featureGate,
  isCounterAllowed,
  type LimitCounter,
  type LimitFeature,
} from "@/store/subscription/format";

export type NavRequirement =
  | { kind: "feature"; feature: LimitFeature }
  | { kind: "counter"; counter: LimitCounter };

/**
 * The capability behind each dashboard destination.
 *
 * Only destinations that are gated as a whole are listed: a page that still
 * works without the feature (menus, menu create, media, settings, messages,
 * complaints, ratings, shifts) stays in the nav and owns its own limit copy.
 * `/dashboard/reports` is keyed on `orders` because the sales report is its
 * primary content; the inventory section inside it is secondary.
 */
const HREF_REQUIREMENTS: Record<string, NavRequirement> = {
  "/dashboard/assistant": { kind: "feature", feature: "ai" },
  "/dashboard/reports": { kind: "feature", feature: "orders" },
  "/dashboard/orders": { kind: "feature", feature: "orders" },
  "/dashboard/debts": { kind: "feature", feature: "orders" },
  "/dashboard/pos": { kind: "feature", feature: "orders" },
  "/dashboard/inventory": { kind: "feature", feature: "inventory" },
  "/dashboard/inventory/counts": { kind: "feature", feature: "inventory" },
  "/dashboard/suppliers": { kind: "feature", feature: "inventory" },
  "/dashboard/purchases": { kind: "feature", feature: "inventory" },
  "/dashboard/stock-proposals": { kind: "feature", feature: "inventory" },
  "/dashboard/recipes": { kind: "feature", feature: "receipts" },
  "/dashboard/employees": { kind: "counter", counter: "employees" },
  "/dashboard/cash-registers": { kind: "counter", counter: "cashRegisters" },
  // The shift page is gated on cash registers for an owner; an employee has no
  // plan snapshot, so the unknown rule keeps it visible there.
  "/dashboard/my-shift": { kind: "counter", counter: "cashRegisters" },
};

/** The plan capability a dashboard href needs, or null when it is ungated. */
export function requirementForHref(href: string): NavRequirement | null {
  return HREF_REQUIREMENTS[href] ?? null;
}

/**
 * Whether one nav destination may be shown. Unknown plan → visible; blocked
 * plan → hidden; anything ungated → always visible.
 */
export function navEntryVisible(
  limits: PlanLimitsResponse | null | undefined,
  href: string
): boolean {
  const requirement = requirementForHref(href);
  if (!requirement) return true;
  if (requirement.kind === "counter") {
    return isCounterAllowed(limits, requirement.counter);
  }
  return featureGate(limits, requirement.feature) !== "blocked";
}

/** `navEntryVisible` for a whole nav array, order preserved. */
export function visibleNavLinks<T extends { href: string }>(
  links: T[],
  limits: PlanLimitsResponse | null | undefined
): T[] {
  return links.filter((link) => navEntryVisible(limits, link.href));
}
