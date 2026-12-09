import { describe, expect, it } from "vitest";
import { formatNumber, normalizeDigits } from "@/libs/price";
import { ORDER_STATUS_FA } from "@/features/order/constants";
import { trendChange } from "@/features/order/trend-view";
import type { OrderTrendPointType } from "@/store/order/orderSlice";
import {
  activeBreakdown,
  averageTicket,
  buildAlerts,
  dayOverDay,
  topItemsWithShare,
} from "./pulse";

/**
 * The rules a Daily Pulse gets wrong silently: a ticket divided by zero orders,
 * a day-over-day badge invented against an empty yesterday, an "in progress"
 * counter that counts completed/cancelled orders, a share bar that is not
 * relative to its own list, and an alert raised for a zero count. Pure helpers
 * only, no DOM — see `CONVENTIONS-frontend.md`.
 */

const point = (
  date: string,
  revenue: number,
  orders = 1
): OrderTrendPointType => ({ date, revenue, orders });

describe("averageTicket", () => {
  it("divides revenue by the number of orders", () => {
    expect(averageTicket(300_000, 3)).toBe(100_000);
  });

  it("is zero when there is no order to divide by", () => {
    expect(averageTicket(300_000, 0)).toBe(0);
    expect(averageTicket(300_000, -1)).toBe(0);
    expect(averageTicket(300_000, Number.NaN)).toBe(0);
  });

  it("keeps the exact quotient and lets the formatter round", () => {
    expect(averageTicket(100, 3)).toBeCloseTo(100 / 3);
  });
});

describe("dayOverDay", () => {
  it("compares the last point with the one before it", () => {
    const points = [
      point("2026-11-28", 100_000),
      point("2026-11-29", 100_000),
      point("2026-11-30", 150_000),
    ];

    expect(dayOverDay(points)).toEqual(trendChange(150_000, 100_000));
    expect(dayOverDay(points)?.tone).toBe("up");
    expect(normalizeDigits(dayOverDay(points)?.label ?? "")).toBe("50");
  });

  it("counts down when today is smaller than yesterday", () => {
    const change = dayOverDay([
      point("2026-11-29", 100_000),
      point("2026-11-30", 80_000),
    ]);

    expect(change?.tone).toBe("down");
    expect(normalizeDigits(change?.label ?? "")).toBe("-20");
  });

  it("draws no badge without two days to compare", () => {
    expect(dayOverDay([])).toBeNull();
    expect(dayOverDay([point("2026-11-30", 100_000)])).toBeNull();
  });

  it("draws no badge when yesterday had no revenue", () => {
    expect(
      dayOverDay([point("2026-11-29", 0), point("2026-11-30", 100_000)])
    ).toBeNull();
  });
});

describe("activeBreakdown", () => {
  it("keeps the five in-progress statuses in workflow order", () => {
    expect(
      activeBreakdown({
        ready: 2,
        pending: 3,
        preparing: 1,
        confirmed: 4,
        served: 5,
        completed: 9,
        cancelled: 7,
      })
    ).toEqual([
      { status: "pending", label: ORDER_STATUS_FA.pending, count: 3 },
      { status: "confirmed", label: ORDER_STATUS_FA.confirmed, count: 4 },
      { status: "preparing", label: ORDER_STATUS_FA.preparing, count: 1 },
      { status: "ready", label: ORDER_STATUS_FA.ready, count: 2 },
      { status: "served", label: ORDER_STATUS_FA.served, count: 5 },
    ]);
  });

  it("omits zero rows and ignores unknown statuses", () => {
    expect(
      activeBreakdown({ pending: 0, preparing: 2, something_else: 8 })
    ).toEqual([
      { status: "preparing", label: ORDER_STATUS_FA.preparing, count: 2 },
    ]);
  });

  it("returns nothing for an empty summary", () => {
    expect(activeBreakdown({})).toEqual([]);
  });
});

describe("topItemsWithShare", () => {
  it("sizes every bar against the largest quantity of the same list", () => {
    expect(
      topItemsWithShare([
        { name: "لاته", qty: 10, revenue: 500_000 },
        { name: "اسپرسو", qty: 5, revenue: 200_000 },
        { name: "چای", qty: 0, revenue: 0 },
      ])
    ).toEqual([
      { name: "لاته", qty: 10, revenue: 500_000, share: 100 },
      { name: "اسپرسو", qty: 5, revenue: 200_000, share: 50 },
      { name: "چای", qty: 0, revenue: 0, share: 0 },
    ]);
  });

  it("rounds a third to a whole percentage", () => {
    const rows = topItemsWithShare([
      { name: "الف", qty: 3, revenue: 30 },
      { name: "ب", qty: 1, revenue: 10 },
    ]);

    expect(rows[1].share).toBe(33);
  });

  it("keeps every share at zero when nothing was sold", () => {
    expect(
      topItemsWithShare([{ name: "چای", qty: 0, revenue: 0 }])[0].share
    ).toBe(0);
    expect(topItemsWithShare([])).toEqual([]);
  });
});

describe("buildAlerts", () => {
  it("builds the three actionable rows in reading order", () => {
    const alerts = buildAlerts({
      summary: {
        active: 4,
        byStatus: { pending: 3, preparing: 1, completed: 10 },
      },
      inventory: {
        lowStockCount: 2,
        expiringCount: 1,
        lowStock: [
          { name: "شیر" },
          { name: "شکر" },
          { name: "قهوه" },
          { name: "فنجان" },
        ],
        expiring: [{ name: "خامه" }],
      },
    });

    expect(alerts.map((alert) => alert.id)).toEqual([
      "active-orders",
      "low-stock",
      "expiring",
    ]);

    expect(alerts[0]).toEqual({
      id: "active-orders",
      tone: "info",
      title: `${formatNumber(4)} سفارش در جریان`,
      detail: `${formatNumber(3)} ${ORDER_STATUS_FA.pending} · ${formatNumber(
        1
      )} ${ORDER_STATUS_FA.preparing}`,
      href: "/dashboard/orders",
    });

    expect(alerts[1]).toEqual({
      id: "low-stock",
      tone: "warning",
      title: `${formatNumber(2)} قلم کم‌موجودی`,
      detail: "شیر، شکر، قهوه",
      href: "/dashboard/inventory",
    });

    expect(alerts[2]).toEqual({
      id: "expiring",
      tone: "danger",
      title: `${formatNumber(1)} بچ نزدیک انقضا`,
      detail: "خامه",
      href: "/dashboard/inventory",
    });
  });

  it("keeps an inventory alert whose preview list is absent", () => {
    const alerts = buildAlerts({
      summary: null,
      inventory: { lowStockCount: 3, expiringCount: 0 },
    });

    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      id: "low-stock",
      tone: "warning",
      detail: "",
    });
  });

  it("never invents an alert for a zero count", () => {
    expect(buildAlerts({})).toEqual([]);
    expect(
      buildAlerts({
        summary: { active: 0, byStatus: {} },
        inventory: { lowStockCount: 0, expiringCount: 0 },
      })
    ).toEqual([]);
    expect(buildAlerts({ summary: null, inventory: null })).toEqual([]);
  });
});
