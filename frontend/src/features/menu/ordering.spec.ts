import { describe, it, expect } from "vitest";
import { featureGate } from "@/store/subscription/format";
import type { PlanLimitsResponse } from "@/store/subscription/subscriptionSlice";
import { orderingBadge } from "./ordering";

/**
 * Pure-helper coverage for the ordering badge (issue #103).
 *
 * The decision itself is the shared `featureGate`; this suite only pins how
 * each gate is painted, and drives it through the exact gate the page calls so
 * the owner badge and the public menu banner cannot drift apart.
 */

/** A full limits snapshot; only `orders` is meaningful for this decision. */
const limitsWith = (orders: boolean): PlanLimitsResponse => ({
  menus: null,
  categories: null,
  items: null,
  orders,
  inventory: false,
  receipts: false,
  ai: false,
  aiRequestsPerMonth: 0,
  employees: 0,
  cashRegisters: 0,
});

const FREE = limitsWith(false);
const PLUS = limitsWith(true);
const PRO = limitsWith(true);

/** The same call the menu editor page makes. */
const badgeFor = (limits: PlanLimitsResponse | null | undefined) =>
  orderingBadge(featureGate(limits, "orders"));

describe("orderingBadge", () => {
  it("is neutral and never claims a status while the plan is unknown", () => {
    for (const limits of [null, undefined]) {
      expect(featureGate(limits, "orders")).toBe("unknown");
      const badge = badgeFor(limits);
      expect(badge.tone).toBe("neutral");
      expect(badge.label).not.toBe("سفارش‌گیری فعال");
      expect(badge.label).not.toBe("سفارش‌گیری غیرفعال");
      expect(badge.upgrade).toBe(false);
    }
  });

  it("shows the disabled badge and offers the upgrade CTA on free", () => {
    expect(featureGate(FREE, "orders")).toBe("blocked");
    const badge = badgeFor(FREE);
    expect(badge.label).toBe("سفارش‌گیری غیرفعال");
    expect(badge.upgrade).toBe(true);
    expect(badge.tone).toBe("neutral");
  });

  it("shows the enabled badge without an upgrade CTA on plus/pro", () => {
    for (const limits of [PLUS, PRO]) {
      expect(featureGate(limits, "orders")).toBe("allowed");
      const badge = badgeFor(limits);
      expect(badge.label).toBe("سفارش‌گیری فعال");
      expect(badge.upgrade).toBe(false);
      expect(badge.tone).toBe("success");
    }
  });
});
