import { describe, it, expect } from "vitest";
import {
  DEBT_PAGE_SIZE,
  buildDebtQuery,
  debtPageInfo,
  readDebtPage,
} from "./pagination";
import type { CustomerDebtItemType } from "./schemas";

const row = (orderId: string): CustomerDebtItemType => ({
  orderId,
  customerId: null,
  customerPhone: "09120000000",
  customerName: "مشتری",
  orderNumber: orderId,
  status: "completed",
  total: 100,
  paid: 0,
  balance: 100,
  createdAt: "2026-01-01T00:00:00.000Z",
  orderCreatedAt: null,
});

const totals = {
  count: 25,
  total: 2500,
  paid: 0,
  balance: 2500,
  openCount: 20,
  debtorsCount: 3,
  unlinkedOpenCount: 2,
  unlinkedDebtorsCount: 1,
};

describe("buildDebtQuery", () => {
  it("sends page and limit with a trimmed search", () => {
    expect(buildDebtQuery({ page: 2, search: "  0912  " })).toEqual({
      page: 2,
      limit: DEBT_PAGE_SIZE,
      search: "0912",
    });
  });

  it("omits search when absent or blank", () => {
    expect(buildDebtQuery({ page: 1 })).toEqual({
      page: 1,
      limit: DEBT_PAGE_SIZE,
    });
    expect(buildDebtQuery({ page: 1, search: "   " })).toEqual({
      page: 1,
      limit: DEBT_PAGE_SIZE,
    });
  });

  it("forwards one customer's id and a non-«all» status filter", () => {
    expect(
      buildDebtQuery({ customerId: "c-1", status: "open" }),
    ).toEqual({
      page: 1,
      limit: DEBT_PAGE_SIZE,
      customerId: "c-1",
      status: "open",
    });
    expect(buildDebtQuery({ status: "settled" })).toEqual({
      page: 1,
      limit: DEBT_PAGE_SIZE,
      status: "settled",
    });
    // «all» is the absence of a filter, never a sent param.
    expect(buildDebtQuery({ status: "all" })).toEqual({
      page: 1,
      limit: DEBT_PAGE_SIZE,
    });
  });

  it("normalises page to at least 1 and clamps limit to the DTO max", () => {
    expect(buildDebtQuery({ page: 0, limit: 0 })).toEqual({
      page: 1,
      limit: 1,
    });
    expect(buildDebtQuery({ page: 7, limit: 100 })).toEqual({
      page: 7,
      limit: 100,
    });
    expect(buildDebtQuery({ page: Number.NaN, limit: 1000 })).toEqual({
      page: 1,
      limit: 100,
    });
  });
});

describe("readDebtPage", () => {
  it("reads items, the real total and totals from the envelope data", () => {
    const items = [row("a"), row("b"), row("c")];
    expect(
      readDebtPage({ data: { items, total: 25, totals } }),
    ).toEqual({ items, total: 25, totals });
  });

  it("does not truncate the server page", () => {
    const items = Array.from({ length: 100 }, (_, i) => row(`row-${i}`));
    expect(readDebtPage({ data: { items, total: 250, totals } }).items).toHaveLength(100);
  });

  it("defaults the unlinked counters to zero when the server omits them", () => {
    const legacy = { ...totals, unlinkedOpenCount: undefined, unlinkedDebtorsCount: undefined };
    delete (legacy as Record<string, unknown>).unlinkedOpenCount;
    delete (legacy as Record<string, unknown>).unlinkedDebtorsCount;
    expect(readDebtPage({ data: { items: [], total: 0, totals: legacy } }).totals)
      .toMatchObject({ unlinkedOpenCount: 0, unlinkedDebtorsCount: 0 });
  });

  it("tolerates a missing or malformed payload", () => {
    expect(readDebtPage(undefined)).toEqual({ items: [], total: 0, totals: null });
    expect(readDebtPage({ data: null })).toEqual({ items: [], total: 0, totals: null });
    expect(
      readDebtPage({ data: { items: "nope", total: "25", totals: null } }),
    ).toEqual({ items: [], total: 0, totals: null });
  });
});

describe("debtPageInfo", () => {
  it("derives pages from the server total, not the current item count", () => {
    // 25 debts at 10 per page = 3 pages even though only 10 arrived.
    expect(debtPageInfo(25, DEBT_PAGE_SIZE, 1)).toEqual({
      totalPages: 3,
      safePage: 1,
    });
    expect(debtPageInfo(25, DEBT_PAGE_SIZE, 3)).toEqual({
      totalPages: 3,
      safePage: 3,
    });
  });

  it("clamps a stale requested page into range", () => {
    expect(debtPageInfo(25, DEBT_PAGE_SIZE, 9)).toEqual({
      totalPages: 3,
      safePage: 3,
    });
  });

  it("shows a single empty page when the server reports no debts", () => {
    expect(debtPageInfo(0, DEBT_PAGE_SIZE, 1)).toEqual({
      totalPages: 1,
      safePage: 1,
    });
    expect(debtPageInfo(0, DEBT_PAGE_SIZE, 5)).toEqual({
      totalPages: 1,
      safePage: 1,
    });
  });

  it("accepts the DTO maximum page size", () => {
    expect(debtPageInfo(25, 100, 1)).toEqual({ totalPages: 1, safePage: 1 });
  });
});
