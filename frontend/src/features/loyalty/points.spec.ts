import { describe, expect, it } from "vitest";
import {
  POINTS_PAGE_SIZE,
  POINTS_REASONS,
  buildCustomerPointsQuery,
  isPointsReason,
  normalizePointsEntry,
  pointsPageInfo,
  pointsReasonLabel,
  pointsReasonTone,
  pointsValueToman,
  readCustomerPoints,
  redemptionState,
} from "./points";

describe("points vocabulary", () => {
  it("recognises exactly the backend reasons", () => {
    expect(POINTS_REASONS).toEqual(["earn", "redeem", "expire", "adjust"]);
    for (const reason of POINTS_REASONS) expect(isPointsReason(reason)).toBe(true);
    for (const bad of ["earned", "", null, 1, "EARN"]) {
      expect(isPointsReason(bad)).toBe(false);
    }
  });

  it("labels each reason in Persian and keeps an unknown one readable", () => {
    expect(POINTS_REASONS.map((reason) => pointsReasonLabel(reason))).toEqual([
      "کسب",
      "خرج‌شده",
      "منقضی",
      "اصلاح",
    ]);
    expect(pointsReasonLabel(null)).toBe("نامشخص");
  });

  it("gives each reason its badge tone, with a neutral fallback", () => {
    expect(pointsReasonTone("earn")).toBe("success");
    expect(pointsReasonTone("redeem")).toBe("info");
    expect(pointsReasonTone("expire")).toBe("danger");
    expect(pointsReasonTone("adjust")).toBe("warning");
    expect(pointsReasonTone(null)).toBe("neutral");
  });
});

describe("buildCustomerPointsQuery", () => {
  it("defaults to the first page at the panel's page size", () => {
    expect(buildCustomerPointsQuery()).toEqual({
      page: 1,
      limit: POINTS_PAGE_SIZE,
    });
  });

  it("clamps page and limit into the DTO bounds", () => {
    expect(buildCustomerPointsQuery({ page: 0, limit: 0 })).toEqual({
      page: 1,
      limit: 1,
    });
    expect(buildCustomerPointsQuery({ page: 2.9, limit: 500 })).toEqual({
      page: 2,
      limit: 100,
    });
    expect(buildCustomerPointsQuery({ page: Number.NaN })).toEqual({
      page: 1,
      limit: POINTS_PAGE_SIZE,
    });
  });

  it("forwards only a known reason", () => {
    expect(buildCustomerPointsQuery({ reason: "earn" })).toMatchObject({
      reason: "earn",
    });
    expect(
      buildCustomerPointsQuery({ reason: "hacked" as never }),
    ).not.toHaveProperty("reason");
  });
});

describe("normalizePointsEntry", () => {
  it("keeps one identified row and its nullable fields", () => {
    expect(
      normalizePointsEntry({
        id: "p-1",
        delta: -50,
        reason: "redeem",
        orderId: "o-1",
        expiresAt: null,
        createdAt: "2026-01-01T00:00:00.000Z",
      }),
    ).toEqual({
      id: "p-1",
      delta: -50,
      reason: "redeem",
      orderId: "o-1",
      expiresAt: null,
      createdAt: "2026-01-01T00:00:00.000Z",
    });
  });

  it("drops a row with no id and never invents a reason", () => {
    expect(normalizePointsEntry({ delta: 5 })).toBeNull();
    expect(normalizePointsEntry(null)).toBeNull();
    expect(normalizePointsEntry("row")).toBeNull();
    const future = normalizePointsEntry({ id: "p-2", reason: "bonus" });
    expect(future?.reason).toBeNull();
  });

  it("reads a missing delta as zero instead of NaN", () => {
    expect(normalizePointsEntry({ id: "p-3", delta: "12" })?.delta).toBe(0);
  });
});

describe("readCustomerPoints", () => {
  const data = {
    customerId: "c-1",
    balance: 120,
    expiringSoon: 20,
    entries: {
      items: [{ id: "p-1", delta: 120, reason: "earn" }],
      total: 1,
      page: 1,
      limit: 10,
    },
  };

  it("reads the envelope and the bare data object alike", () => {
    expect(readCustomerPoints({ data })?.balance).toBe(120);
    expect(readCustomerPoints(data)?.customerId).toBe("c-1");
  });

  it("refuses a payload with no customer id", () => {
    expect(readCustomerPoints({ data: { balance: 1 } })).toBeNull();
    expect(readCustomerPoints(null)).toBeNull();
    expect(readCustomerPoints("x")).toBeNull();
  });

  it("normalises a malformed body instead of painting NaN", () => {
    const parsed = readCustomerPoints({
      data: {
        customerId: "c-1",
        balance: "oops",
        expiringSoon: -5,
        entries: { items: [null, { id: "p-1" }], total: "x" },
      },
    });
    expect(parsed).toMatchObject({
      balance: 0,
      expiringSoon: 0,
      entries: { total: 1, page: 1, limit: POINTS_PAGE_SIZE },
    });
    expect(parsed?.entries.items).toHaveLength(1);
  });
});

describe("pointsPageInfo", () => {
  it("always has one page, even for an empty ledger", () => {
    expect(pointsPageInfo(0, 1)).toEqual({ totalPages: 1, safePage: 1 });
  });

  it("derives the page count from the server total and clamps the page", () => {
    expect(pointsPageInfo(25, 3, 10)).toEqual({ totalPages: 3, safePage: 3 });
    expect(pointsPageInfo(25, 9, 10)).toEqual({ totalPages: 3, safePage: 3 });
    expect(pointsPageInfo(25, 0, 10)).toEqual({ totalPages: 3, safePage: 1 });
  });
});

describe("pointsValueToman", () => {
  it("prices the outstanding balance at the tenant's point value", () => {
    expect(pointsValueToman(120, 2)).toBe(240);
  });

  it("never returns NaN or a negative liability", () => {
    expect(pointsValueToman(-5, 2)).toBe(0);
    expect(pointsValueToman(Number.NaN, 2)).toBe(0);
    expect(pointsValueToman(120, undefined)).toBe(0);
    expect(pointsValueToman(120, -3)).toBe(0);
  });
});

describe("redemptionState", () => {
  it("refuses while the programme is off", () => {
    const state = redemptionState({ enabled: false, redemptionValue: 2 });
    expect(state.canRedeem).toBe(false);
    expect(state.reason).toContain("خاموش");
  });

  it("refuses when one point is worth nothing", () => {
    for (const redemptionValue of [0, -1]) {
      const state = redemptionState({ enabled: true, redemptionValue });
      expect(state.canRedeem).toBe(false);
      expect(state.reason).toContain("ارزش هر امتیاز صفر");
    }
  });

  it("refuses an empty balance", () => {
    const state = redemptionState({
      enabled: true,
      redemptionValue: 2,
      balance: 0,
    });
    expect(state).toEqual({
      canRedeem: false,
      maxPoints: 0,
      reason: "این مشتری امتیازی برای خرج کردن ندارد.",
    });
  });

  it("prices the whole balance when no order is known", () => {
    expect(
      redemptionState({ enabled: true, redemptionValue: 2, balance: 120 }),
    ).toEqual({ canRedeem: true, maxPoints: 120, reason: null });
  });

  it("caps by the order net as well as the balance", () => {
    expect(
      redemptionState({
        enabled: true,
        redemptionValue: 2,
        balance: 120,
        orderNet: 100,
      }),
    ).toEqual({ canRedeem: true, maxPoints: 50, reason: null });
  });

  it("refuses when the order is too small for one point", () => {
    const state = redemptionState({
      enabled: true,
      redemptionValue: 1000,
      balance: 120,
      orderNet: 500,
    });
    expect(state.canRedeem).toBe(false);
    expect(state.reason).toContain("مبلغ سفارش");
  });

  it("keeps the unknown-config case permissive (the server decides)", () => {
    expect(redemptionState({})).toEqual({
      canRedeem: true,
      maxPoints: null,
      reason: null,
    });
  });
});
