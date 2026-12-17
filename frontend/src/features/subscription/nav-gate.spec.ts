import { describe, expect, it } from "vitest";
import type { PlanLimitsResponse } from "@/store/subscription/subscriptionSlice";
import {
  navEntryVisible,
  requirementForHref,
  visibleNavLinks,
} from "./nav-gate";

/**
 * Pure-helper coverage for the plan-aware nav policy — no DOM, no store: see
 * `CONVENTIONS-frontend.md`. The contract is three states: unknown → visible,
 * allowed → visible, blocked → hidden. Hiding is the policy, so no entry can
 * ever lead to a locked page.
 */

/** `free` — every boolean feature off, no employee or register seats. */
const FREE_LIMITS: PlanLimitsResponse = {
  menus: 1,
  categories: 10,
  items: 100,
  orders: false,
  inventory: false,
  receipts: false,
  ai: false,
  aiRequestsPerMonth: 0,
  employees: 0,
  cashRegisters: 0,
};

/** `plus` — all features on, capped seats. */
const PLUS_LIMITS: PlanLimitsResponse = {
  menus: null,
  categories: null,
  items: null,
  orders: true,
  inventory: true,
  receipts: true,
  ai: true,
  aiRequestsPerMonth: 100,
  employees: 2,
  cashRegisters: 2,
};

/** `pro` — all features on, unlimited seats. */
const PRO_LIMITS: PlanLimitsResponse = {
  menus: null,
  categories: null,
  items: null,
  orders: true,
  inventory: true,
  receipts: true,
  ai: true,
  aiRequestsPerMonth: 1000,
  employees: null,
  cashRegisters: null,
};

const GATED_HREFS = [
  "/dashboard/assistant",
  "/dashboard/reports",
  "/dashboard/orders",
  "/dashboard/debts",
  "/dashboard/pos",
  "/dashboard/inventory",
  "/dashboard/inventory/counts",
  "/dashboard/suppliers",
  "/dashboard/purchases",
  "/dashboard/stock-proposals",
  "/dashboard/recipes",
  "/dashboard/employees",
  "/dashboard/cash-registers",
  "/dashboard/my-shift",
];

const UNGATED_HREFS = [
  "/dashboard",
  "/dashboard/menus",
  "/dashboard/menu/create",
  "/dashboard/complaints",
  "/dashboard/messages",
  "/dashboard/ratings",
  "/dashboard/settings",
  "/dashboard/shifts",
  "/dashboard/media",
  // Campaigns are owner-role gated, not plan gated: the backend has no
  // campaign capability in the subscription limits.
  "/dashboard/campaigns",
];

describe("requirementForHref", () => {
  it("maps a gated destination to the capability its page checks", () => {
    expect(requirementForHref("/dashboard/orders")).toEqual({
      kind: "feature",
      feature: "orders",
    });
    expect(requirementForHref("/dashboard/recipes")).toEqual({
      kind: "feature",
      feature: "receipts",
    });
    expect(requirementForHref("/dashboard/employees")).toEqual({
      kind: "counter",
      counter: "employees",
    });
  });

  it("leaves an ungated or unknown destination alone", () => {
    expect(requirementForHref("/dashboard/settings")).toBeNull();
    expect(requirementForHref("/dashboard/not-a-route")).toBeNull();
  });
});

describe("navEntryVisible", () => {
  it("keeps every entry while the plan is unknown — never a flash of locks", () => {
    for (const limits of [null, undefined]) {
      for (const href of [...GATED_HREFS, ...UNGATED_HREFS]) {
        expect(navEntryVisible(limits, href)).toBe(true);
      }
    }
  });

  it("hides every gated destination the free plan does not include", () => {
    for (const href of GATED_HREFS) {
      expect(navEntryVisible(FREE_LIMITS, href)).toBe(false);
    }
  });

  it("shows every gated destination on plus and pro", () => {
    for (const limits of [PLUS_LIMITS, PRO_LIMITS]) {
      for (const href of GATED_HREFS) {
        expect(navEntryVisible(limits, href)).toBe(true);
      }
    }
  });

  it("never hides an ungated destination", () => {
    for (const limits of [null, FREE_LIMITS, PLUS_LIMITS]) {
      for (const href of UNGATED_HREFS) {
        expect(navEntryVisible(limits, href)).toBe(true);
      }
    }
  });

  it("treats a zero counter cap as not included and a positive cap as included", () => {
    const noRegisters = { ...PLUS_LIMITS, cashRegisters: 0 };
    expect(navEntryVisible(noRegisters, "/dashboard/cash-registers")).toBe(
      false
    );
    expect(navEntryVisible(noRegisters, "/dashboard/my-shift")).toBe(false);
    expect(
      navEntryVisible({ ...PLUS_LIMITS, cashRegisters: 1 }, "/dashboard/my-shift")
    ).toBe(true);
  });

  it("treats an unlimited counter cap as included", () => {
    expect(navEntryVisible(PRO_LIMITS, "/dashboard/employees")).toBe(true);
  });

  it("hides a feature only when that feature is off, not its siblings", () => {
    const ordersOnly = {
      ...FREE_LIMITS,
      orders: true,
    };
    expect(navEntryVisible(ordersOnly, "/dashboard/orders")).toBe(true);
    expect(navEntryVisible(ordersOnly, "/dashboard/inventory")).toBe(false);
    expect(navEntryVisible(ordersOnly, "/dashboard/assistant")).toBe(false);
  });
});

describe("visibleNavLinks", () => {
  const links = [
    { href: "/dashboard", label: "خانه" },
    { href: "/dashboard/orders", label: "سفارش‌ها" },
    { href: "/dashboard/settings", label: "تنظیمات" },
    { href: "/dashboard/inventory", label: "انبار" },
  ];

  it("keeps the array untouched while the plan is unknown", () => {
    expect(visibleNavLinks(links, null)).toEqual(links);
  });

  it("drops blocked entries and preserves the declared order", () => {
    const visible = visibleNavLinks(
      links,
      { ...FREE_LIMITS, orders: true }
    );
    expect(visible.map((link) => link.href)).toEqual([
      "/dashboard",
      "/dashboard/orders",
      "/dashboard/settings",
    ]);
  });

  it("keeps everything on a plan that includes everything", () => {
    expect(visibleNavLinks(links, PRO_LIMITS)).toEqual(links);
  });
});
