import { describe, it, expect } from "vitest";
import { formatNumber, formatPrice } from "@/libs/price";
import type { PlanLimitsResponse, PlanResponse } from "./subscriptionSlice";
import {
  ENABLED_LABEL,
  NOT_IN_PLAN_LABEL,
  PLAN_DURATIONS,
  UNLIMITED_LABEL,
  describeLimit,
  durationBasePrice,
  durationDiscountPercent,
  durationLabel,
  durationPrice,
  durationPriceSuffix,
  featureGate,
  formatToman,
  isUnlimited,
  planFeatureRows,
  toFaDigits,
  upgradeTargetForCounter,
  upgradeTargetForFeature,
  usageRatio,
} from "./format";

/**
 * Pure-helper coverage for the plan catalogue — no DOM, no store: see
 * `CONVENTIONS-frontend.md`. The point of this suite is the THREE-STATE rule:
 * `null` (unlimited), `0` (not in the plan) and `n > 0` (a cap) must never
 * collapse into each other, on either page.
 */

/** `free` — the seed's cheap plan: real caps, every feature off. */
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
  loyalty: false,
};

/** `plus` — mixed: unlimited counters, capped seats, all features on. */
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
  loyalty: true,
};

/** `pro` — everything unlimited, every feature on. */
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
  loyalty: true,
};

const ROW_ORDER = [
  "menus",
  "categories",
  "items",
  "orders",
  "inventory",
  "receipts",
  "ai",
  "loyalty",
  "employees",
  "cashRegisters",
];

const rowOf = (limits: PlanLimitsResponse, key: string) => {
  const row = planFeatureRows(limits).find((r) => r.key === key);
  if (!row) throw new Error(`row "${key}" is missing from planFeatureRows`);
  return row;
};

describe("isUnlimited", () => {
  it("is true only for null", () => {
    expect(isUnlimited(null)).toBe(true);
    expect(isUnlimited(0)).toBe(false);
    expect(isUnlimited(5)).toBe(false);
  });
});

describe("describeLimit", () => {
  it("prints «نامحدود» for an unlimited cap", () => {
    expect(describeLimit(null)).toBe("نامحدود");
    expect(describeLimit(null)).toBe(UNLIMITED_LABEL);
  });

  it("prints the not-in-plan state for 0 — never «نامحدود»", () => {
    expect(describeLimit(0)).toBe("غیرفعال");
    expect(describeLimit(0)).toBe(NOT_IN_PLAN_LABEL);
    expect(describeLimit(0)).not.toBe(UNLIMITED_LABEL);
  });

  it("prints a hard cap as a Persian-digit count", () => {
    expect(describeLimit(100)).toBe(`${formatNumber(100)} مورد`);
    expect(describeLimit(100)).toMatch(/[۰-۹]/);
    expect(describeLimit(100)).not.toBe(UNLIMITED_LABEL);
    expect(describeLimit(100)).not.toBe(NOT_IN_PLAN_LABEL);
  });
});

describe("usageRatio", () => {
  it("has nothing to fill when the plan is unlimited", () => {
    expect(usageRatio(0, null)).toBeNull();
    expect(usageRatio(42, null)).toBeNull();
  });

  it("is the plain percentage under the cap", () => {
    expect(usageRatio(99, 100)).toBe(99);
    expect(usageRatio(12, 100)).toBe(12);
    expect(usageRatio(0, 100)).toBe(0);
  });

  it("clamps at 100 when usage is over the cap", () => {
    expect(usageRatio(101, 100)).toBe(100);
    expect(usageRatio(1000, 100)).toBe(100);
  });

  it("never returns a negative or an unusable width", () => {
    expect(usageRatio(-5, 100)).toBe(0);
    expect(usageRatio(1, 0)).toBeNull();
    expect(usageRatio(Number.NaN, 100)).toBeNull();
  });
});

describe("formatToman", () => {
  it("is the app's money helper, so there is one formatter and not two", () => {
    expect(formatToman(0)).toBe(formatPrice(0));
    expect(formatToman(129000)).toBe(formatPrice(129000));
  });

  it("carries the تومان suffix and Persian digits", () => {
    expect(formatToman(0)).toContain("تومان");
    expect(formatToman(129000)).toContain("تومان");
    expect(formatToman(129000)).toMatch(/[۰-۹]/);
    expect(formatToman(129000)).not.toMatch(/[0-9]/);
    expect(toFaDigits(129000)).toBe(formatNumber(129000));
  });
});

/**
 * The locked 1/6/12 contract: each card must print the exact total the backend
 * bills, so a price on the marketing page can never disagree with the gateway.
 */
describe("durationPrice", () => {
  it("offers exactly the three purchasable terms", () => {
    expect(PLAN_DURATIONS).toEqual([1, 6, 12]);
  });

  it("prints the contract totals for پلاس (450,000/month)", () => {
    expect(durationPrice(450000, 1)).toBe(450000);
    expect(durationPrice(450000, 6)).toBe(2430000);
    expect(durationPrice(450000, 12)).toBe(4320000);
  });

  it("prints the contract totals for پرو (980,000/month)", () => {
    expect(durationPrice(980000, 1)).toBe(980000);
    expect(durationPrice(980000, 6)).toBe(5292000);
    expect(durationPrice(980000, 12)).toBe(9408000);
  });

  it("keeps the free plan at zero for every term", () => {
    for (const months of PLAN_DURATIONS) {
      expect(durationPrice(0, months)).toBe(0);
    }
  });

  it("rounds the discounted total like the backend does", () => {
    expect(durationPrice(1, 6)).toBe(5); // Math.round(5.4)
    expect(durationPrice(1, 12)).toBe(10); // Math.round(9.6)
  });
});

describe("durationBasePrice", () => {
  it("is the undiscounted monthly rate over the term", () => {
    expect(durationBasePrice(450000, 1)).toBe(450000);
    expect(durationBasePrice(450000, 6)).toBe(2700000);
    expect(durationBasePrice(450000, 12)).toBe(5400000);
    expect(durationBasePrice(980000, 12)).toBe(11760000);
  });

  it("is always at least the discounted price", () => {
    for (const monthly of [450000, 980000]) {
      for (const months of PLAN_DURATIONS) {
        expect(durationBasePrice(monthly, months)).toBeGreaterThanOrEqual(
          durationPrice(monthly, months)
        );
      }
    }
  });
});

describe("durationDiscountPercent", () => {
  it("is 10 for 6 months and 20 for 12, zero otherwise", () => {
    expect(durationDiscountPercent(1)).toBe(0);
    expect(durationDiscountPercent(6)).toBe(10);
    expect(durationDiscountPercent(12)).toBe(20);
  });

  it("does not invent a discount for a retired term", () => {
    expect(durationDiscountPercent(3)).toBe(0);
    expect(durationDiscountPercent(0)).toBe(0);
  });
});

describe("durationLabel", () => {
  it("names the three purchasable terms", () => {
    expect(durationLabel(1)).toBe("ماهانه");
    expect(durationLabel(6)).toBe("۶ ماهه");
    expect(durationLabel(12)).toBe("سالانه");
  });

  it("still names a legacy term in Persian digits", () => {
    expect(durationLabel(3)).toBe(`${formatNumber(3)} ماهه`);
    expect(durationLabel(3)).toBe("۳ ماهه");
    expect(durationLabel(3)).toMatch(/[۰-۹]/);
    expect(durationLabel(3)).not.toMatch(/[0-9]/);
  });
});

describe("durationPriceSuffix", () => {
  it("explains what a term's total covers", () => {
    expect(durationPriceSuffix(1)).toBe("/ ماه");
    expect(durationPriceSuffix(6)).toBe("برای ۶ ماه");
    expect(durationPriceSuffix(12)).toBe("برای ۱ سال");
    expect(durationPriceSuffix(3)).toBe("برای ۳ ماهه");
  });

  it("uses Persian digits only", () => {
    for (const months of PLAN_DURATIONS) {
      expect(durationPriceSuffix(months)).not.toMatch(/[0-9]/);
    }
  });
});

describe("planFeatureRows", () => {
  it("keeps the fixed order both pages render", () => {
    expect(planFeatureRows(FREE_LIMITS).map((r) => r.key)).toEqual(ROW_ORDER);
    expect(planFeatureRows(PRO_LIMITS).map((r) => r.key)).toEqual(ROW_ORDER);
  });

  it("gives every row a Persian label", () => {
    for (const row of planFeatureRows(PLUS_LIMITS)) {
      expect(row.label.trim().length).toBeGreaterThan(0);
      expect(row.value.trim().length).toBeGreaterThan(0);
    }
  });

  it("renders a capped counter with its number", () => {
    const items = rowOf(FREE_LIMITS, "items");
    expect(items.value).toBe(describeLimit(100));
    expect(items.allowed).toBe(true);
  });

  it("renders 0 as not-in-plan, not as unlimited", () => {
    for (const key of ["employees", "cashRegisters"]) {
      const row = rowOf(FREE_LIMITS, key);
      expect(row.value).toBe(NOT_IN_PLAN_LABEL);
      expect(row.value).not.toBe(UNLIMITED_LABEL);
      expect(row.allowed).toBe(false);
    }
  });

  it("renders null as unlimited and allowed", () => {
    const menus = rowOf(PRO_LIMITS, "menus");
    expect(menus.value).toBe(UNLIMITED_LABEL);
    expect(menus.allowed).toBe(true);
    expect(rowOf(PRO_LIMITS, "cashRegisters").value).toBe(UNLIMITED_LABEL);
  });

  it("renders a boolean feature as «فعال» / «غیرفعال»", () => {
    expect(rowOf(PLUS_LIMITS, "orders").value).toBe(ENABLED_LABEL);
    expect(rowOf(PLUS_LIMITS, "orders").allowed).toBe(true);
    expect(rowOf(FREE_LIMITS, "ai").value).toBe(NOT_IN_PLAN_LABEL);
    expect(rowOf(FREE_LIMITS, "ai").allowed).toBe(false);
    expect(rowOf(PLUS_LIMITS, "loyalty").value).toBe(ENABLED_LABEL);
    expect(rowOf(FREE_LIMITS, "loyalty").value).toBe(NOT_IN_PLAN_LABEL);
  });

  it("renders a zero AI quota as not-in-plan on a plan with AI off", () => {
    // The free plan has `ai: false` AND `aiRequestsPerMonth: 0` — the two
    // states must not be confused with each other or with a cap.
    expect(rowOf(FREE_LIMITS, "ai").value).not.toBe(describeLimit(100));
    expect(rowOf(FREE_LIMITS, "ai").allowed).toBe(false);
  });
});

/** One catalogue entry; only the fields the gate reads are meaningful. */
const planOf = (
  key: "free" | "plus" | "pro",
  sortOrder: number,
  limits: PlanLimitsResponse,
  isActive = true
): PlanResponse => ({
  id: key,
  key,
  name: key,
  description: "",
  price: 0,
  sortOrder,
  isActive,
  limits,
});

const CATALOGUE = [
  planOf("pro", 3, PRO_LIMITS),
  planOf("free", 1, FREE_LIMITS),
  planOf("plus", 2, PLUS_LIMITS),
];

describe("featureGate", () => {
  it("is unknown without a snapshot — never a guessed «allowed»", () => {
    expect(featureGate(null, "orders")).toBe("unknown");
    expect(featureGate(undefined, "inventory")).toBe("unknown");
    expect(featureGate(null, "ai")).not.toBe("allowed");
  });

  it("is blocked when the plan does not include the feature", () => {
    expect(featureGate(FREE_LIMITS, "orders")).toBe("blocked");
    expect(featureGate(FREE_LIMITS, "inventory")).toBe("blocked");
    expect(featureGate(FREE_LIMITS, "receipts")).toBe("blocked");
    expect(featureGate(FREE_LIMITS, "ai")).toBe("blocked");
    expect(featureGate(FREE_LIMITS, "loyalty")).toBe("blocked");
  });

  it("is allowed when the plan includes the feature", () => {
    for (const limits of [PLUS_LIMITS, PRO_LIMITS]) {
      expect(featureGate(limits, "orders")).toBe("allowed");
      expect(featureGate(limits, "inventory")).toBe("allowed");
      expect(featureGate(limits, "receipts")).toBe("allowed");
      expect(featureGate(limits, "ai")).toBe("allowed");
      expect(featureGate(limits, "loyalty")).toBe("allowed");
    }
  });

  it("keeps a snapshot without the loyalty field permissive", () => {
    const withoutField: PlanLimitsResponse = {
      ...PLUS_LIMITS,
      loyalty: undefined,
    };
    expect(featureGate(withoutField, "loyalty")).toBe("allowed");
  });
});

describe("upgradeTargetForFeature", () => {
  it("is undefined while the catalogue is unknown", () => {
    expect(upgradeTargetForFeature([], "orders")).toBeUndefined();
    expect(upgradeTargetForFeature(null, "orders")).toBeUndefined();
    expect(upgradeTargetForFeature(undefined, "inventory")).toBeUndefined();
  });

  it("picks the cheapest plan by sortOrder, not array order", () => {
    expect(upgradeTargetForFeature(CATALOGUE, "orders")).toBe("plus");
    expect(upgradeTargetForFeature(CATALOGUE, "inventory")).toBe("plus");
    expect(upgradeTargetForFeature(CATALOGUE, "receipts")).toBe("plus");
  });

  it("is null when no active plan includes the feature", () => {
    const allFree = [
      planOf("free", 1, FREE_LIMITS),
      planOf("plus", 2, FREE_LIMITS),
      planOf("pro", 3, FREE_LIMITS),
    ];
    expect(upgradeTargetForFeature(allFree, "ai")).toBeNull();
  });

  it("ignores inactive plans and an all-inactive catalogue", () => {
    const withInactive = [
      planOf("plus", 1, PLUS_LIMITS, false),
      planOf("pro", 2, PRO_LIMITS),
    ];
    expect(upgradeTargetForFeature(withInactive, "orders")).toBe("pro");
    expect(
      upgradeTargetForFeature(
        [planOf("plus", 1, PLUS_LIMITS, false)],
        "orders"
      )
    ).toBeUndefined();
  });
});

describe("upgradeTargetForCounter", () => {
  it("is undefined while the catalogue is unknown", () => {
    expect(upgradeTargetForCounter([], "employees")).toBeUndefined();
    expect(upgradeTargetForCounter(null, "cashRegisters")).toBeUndefined();
    expect(upgradeTargetForCounter(undefined, "employees")).toBeUndefined();
  });

  it("picks the cheapest plan by sortOrder, not array order", () => {
    expect(upgradeTargetForCounter(CATALOGUE, "employees")).toBe("plus");
    expect(upgradeTargetForCounter(CATALOGUE, "cashRegisters")).toBe("plus");
  });

  it("skips a plan whose cap is 0 even when it is cheaper", () => {
    // Only `pro` has employees; the free entry must not win on array order.
    const proOnly = [
      planOf("free", 1, FREE_LIMITS),
      planOf("pro", 3, PRO_LIMITS),
    ];
    expect(upgradeTargetForCounter(proOnly, "employees")).toBe("pro");
  });

  it("treats an unlimited (null) cap as included", () => {
    expect(
      upgradeTargetForCounter([planOf("pro", 1, PRO_LIMITS)], "cashRegisters")
    ).toBe("pro");
  });

  it("is null when no active plan includes the counter", () => {
    const allFree = [
      planOf("free", 1, FREE_LIMITS),
      planOf("plus", 2, FREE_LIMITS),
      planOf("pro", 3, FREE_LIMITS),
    ];
    expect(upgradeTargetForCounter(allFree, "cashRegisters")).toBeNull();
  });

  it("ignores inactive plans and an all-inactive catalogue", () => {
    const withInactive = [
      planOf("plus", 1, PLUS_LIMITS, false),
      planOf("pro", 2, PRO_LIMITS),
    ];
    expect(upgradeTargetForCounter(withInactive, "employees")).toBe("pro");
    expect(
      upgradeTargetForCounter(
        [planOf("plus", 1, PLUS_LIMITS, false)],
        "employees"
      )
    ).toBeUndefined();
  });
});