import { describe, expect, it } from "vitest";
import { parsePlansEnvelope } from "./plans-server";

const limits = {
  menus: 3,
  categories: 100,
  items: 300,
  orders: true,
  inventory: true,
  receipts: true,
  ai: true,
  loyalty: true,
  aiRequestsPerMonth: 100,
  employees: 2,
  cashRegisters: 2,
};

function plan(overrides: Record<string, unknown> = {}) {
  return {
    id: "p1",
    key: "plus",
    name: "پلن پلاس",
    description: "سفارش‌دهی و انبار",
    price: 450000,
    sortOrder: 2,
    isActive: true,
    limits: { ...limits },
    ...overrides,
  };
}

describe("parsePlansEnvelope", () => {
  it("parses a valid catalogue and sorts by sortOrder", () => {
    const body = {
      statusCode: 200,
      success: true,
      data: [
        plan({ id: "p2", key: "pro", name: "پلن پرو", sortOrder: 3 }),
        plan({ id: "p0", key: "free", name: "پلن رایگان", price: 0, sortOrder: 1 }),
        plan(),
      ],
    };
    const plans = parsePlansEnvelope(body);
    expect(plans.map((p) => p.key)).toEqual(["free", "plus", "pro"]);
    expect(plans[1].price).toBe(450000);
  });

  it("tolerates extra backend fields (e.g. storageBytes on limits)", () => {
    const body = { data: [plan({ limits: { ...limits, storageBytes: 1073741824 } })] };
    expect(parsePlansEnvelope(body)).toHaveLength(1);
  });

  it("returns [] for a non-envelope or non-array payload", () => {
    expect(parsePlansEnvelope(null)).toEqual([]);
    expect(parsePlansEnvelope({ success: true })).toEqual([]);
    expect(parsePlansEnvelope({ data: "nope" })).toEqual([]);
  });

  it("returns [] when any entry is malformed (all-or-nothing)", () => {
    const badPrice = { data: [plan(), plan({ id: "p2", price: "450000" })] };
    expect(parsePlansEnvelope(badPrice)).toEqual([]);
    const badKey = { data: [plan({ key: "enterprise" })] };
    expect(parsePlansEnvelope(badKey)).toEqual([]);
    const badLimits = { data: [plan({ limits: { ...limits, orders: "yes" } })] };
    expect(parsePlansEnvelope(badLimits)).toEqual([]);
  });

  it("accepts unlimited (null) caps and a missing loyalty flag", () => {
    const unlimited = {
      data: [
        plan({
          limits: {
            menus: null,
            categories: null,
            items: null,
            orders: true,
            inventory: true,
            receipts: true,
            ai: true,
            aiRequestsPerMonth: null,
            employees: null,
            cashRegisters: null,
          },
        }),
      ],
    };
    expect(parsePlansEnvelope(unlimited)).toHaveLength(1);
  });
});
