import { describe, expect, it } from "vitest";
import {
  CUSTOMER_PAGE_SIZE,
  CUSTOMER_SEARCH_MAX,
  CUSTOMERS_ERROR_FALLBACK,
  CUSTOMERS_SEARCH_STORAGE_KEY,
  buildCustomerListQuery,
  customerListView,
  customerPageInfo,
  normalizeCustomer,
  normalizeCustomerSearch,
  readCustomerPage,
} from "./list";

const row = (overrides: Record<string, unknown> = {}) => ({
  _id: "c-1",
  id: "c-1",
  name: "سارا",
  phone: "09120000000",
  notes: "",
  preferences: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  ...overrides,
});

describe("CUSTOMERS_SEARCH_STORAGE_KEY", () => {
  it("is the debts→customers phone hand-off slot (never a URL)", () => {
    expect(CUSTOMERS_SEARCH_STORAGE_KEY).toBe("avyd:customers-search");
  });
});

describe("buildCustomerListQuery", () => {
  it("trims the search term and keeps the server paging fields", () => {
    expect(
      buildCustomerListQuery({ search: "  0912  ", page: 2, limit: 5 }),
    ).toEqual({ search: "0912", page: 2, limit: 5 });
  });

  it("drops an empty search and clamps nonsense paging", () => {
    expect(buildCustomerListQuery({ search: "   ", page: 0, limit: 0 })).toEqual({
      page: 1,
      limit: 1,
    });
    expect(
      buildCustomerListQuery({ search: undefined, page: NaN, limit: 999 }),
    ).toEqual({ page: 1, limit: 100 });
  });

  it("clamps the search term to the backend's 80-char DTO limit", () => {
    const atLimit = "ا".repeat(CUSTOMER_SEARCH_MAX);
    expect(buildCustomerListQuery({ search: atLimit }).search).toBe(atLimit);

    const overLimit = "ب".repeat(CUSTOMER_SEARCH_MAX + 20);
    expect(buildCustomerListQuery({ search: overLimit }).search).toBe(
      overLimit.slice(0, CUSTOMER_SEARCH_MAX),
    );
  });

  it("defaults to the first page of the documented page size", () => {
    expect(buildCustomerListQuery()).toEqual({
      page: 1,
      limit: CUSTOMER_PAGE_SIZE,
    });
  });

  it("normalizes phone-like terms but leaves name terms untouched", () => {
    expect(normalizeCustomerSearch("+98 912 345 6789")).toBe("09123456789");
    expect(normalizeCustomerSearch("00989123456789")).toBe("09123456789");
    expect(normalizeCustomerSearch("۰۹۱۲۳۴۵۶۷۸۹")).toBe("09123456789");
    expect(normalizeCustomerSearch("  سارا محمدی ")).toBe("سارا محمدی");
    expect(normalizeCustomerSearch("0912 سارا")).toBe("0912 سارا");
    expect(buildCustomerListQuery({ search: "+98 912 345 6789" }).search).toBe(
      "09123456789",
    );
  });

  it("sends archived only for the archived view", () => {
    expect(buildCustomerListQuery({ archived: true })).toEqual({
      page: 1,
      limit: CUSTOMER_PAGE_SIZE,
      archived: true,
    });
    expect(buildCustomerListQuery({ archived: false })).toEqual({
      page: 1,
      limit: CUSTOMER_PAGE_SIZE,
    });
  });

  it("sends hasDebt only when the بدهکارها filter is on", () => {
    expect(buildCustomerListQuery({ hasDebt: true })).toEqual({
      page: 1,
      limit: CUSTOMER_PAGE_SIZE,
      hasDebt: true,
    });
    expect(buildCustomerListQuery({ hasDebt: false })).toEqual({
      page: 1,
      limit: CUSTOMER_PAGE_SIZE,
    });
  });
});

describe("normalizeCustomer stats", () => {
  const ZERO = {
    ordersCount: 0,
    totalSpent: 0,
    debtBalance: 0,
    openDebtsCount: 0,
    lastOrderAt: null,
  };

  it("reads the server stats block", () => {
    expect(
      normalizeCustomer(
        row({
          stats: {
            ordersCount: 7,
            totalSpent: 1250000,
            debtBalance: 300000,
            openDebtsCount: 2,
            lastOrderAt: "2026-02-01T00:00:00.000Z",
          },
        }),
      )?.stats,
    ).toEqual({
      ordersCount: 7,
      totalSpent: 1250000,
      debtBalance: 300000,
      openDebtsCount: 2,
      lastOrderAt: "2026-02-01T00:00:00.000Z",
    });
  });

  it("reads a missing or malformed block as zeros, never NaN", () => {
    expect(normalizeCustomer(row())?.stats).toEqual(ZERO);
    expect(
      normalizeCustomer(row({ stats: { ordersCount: "x", totalSpent: NaN } }))
        ?.stats,
    ).toEqual(ZERO);
  });
});

describe("normalizeCustomer", () => {
  it("keeps a complete row", () => {
    expect(normalizeCustomer(row())).toMatchObject({
      _id: "c-1",
      id: "c-1",
      name: "سارا",
      phone: "09120000000",
    });
  });

  it("falls back to id when the legacy _id is absent", () => {
    expect(normalizeCustomer(row({ _id: undefined }))?._id).toBe("c-1");
  });

  it("drops rows with no id and non-objects", () => {
    expect(normalizeCustomer(row({ _id: undefined, id: undefined }))).toBeNull();
    expect(normalizeCustomer(null)).toBeNull();
    expect(normalizeCustomer("customer")).toBeNull();
  });
});

describe("readCustomerPage", () => {
  it("reads the page and the server total from the envelope", () => {
    const page = readCustomerPage({
      data: [row(), row({ _id: "c-2", id: "c-2" })],
      meta: { page: 2, limit: 10, total: 25, totalPages: 3 },
    });
    expect(page.items).toHaveLength(2);
    expect(page.total).toBe(25);
    expect(page.page).toBe(2);
    expect(page.limit).toBe(10);
  });

  it("tolerates a missing payload", () => {
    expect(readCustomerPage(undefined)).toEqual({
      items: [],
      total: 0,
      page: 1,
      limit: CUSTOMER_PAGE_SIZE,
    });
    expect(readCustomerPage({ data: null })).toEqual({
      items: [],
      total: 0,
      page: 1,
      limit: CUSTOMER_PAGE_SIZE,
    });
  });
});

describe("customerPageInfo", () => {
  it("derives the page count from the server total, not the loaded rows", () => {
    expect(customerPageInfo(25, 1, 10)).toEqual({
      totalPages: 3,
      safePage: 1,
    });
  });

  it("clamps an out-of-range page", () => {
    expect(customerPageInfo(25, 9, 10)).toEqual({
      totalPages: 3,
      safePage: 3,
    });
  });

  it("keeps an empty list on page one", () => {
    expect(customerPageInfo(0, 4, 10)).toEqual({
      totalPages: 1,
      safePage: 1,
    });
  });
});

describe("customerListView", () => {
  it("distinguishes loading, empty and ready", () => {
    expect(
      customerListView({ pending: true, error: null, count: 0 }).state,
    ).toBe("loading");
    expect(
      customerListView({ pending: false, error: null, count: 0 }).state,
    ).toBe("empty");
    expect(
      customerListView({ pending: false, error: null, count: 3 }).state,
    ).toBe("ready");
  });

  it("never paints a failure as the empty state", () => {
    const view = customerListView({
      pending: false,
      error: { message: "Rejected" },
      count: 0,
    });
    expect(view.state).toBe("error");
    // A Latin-only serialized message is not shown to the owner.
    expect(view.message).toBe(CUSTOMERS_ERROR_FALLBACK);
  });

  it("keeps existing rows with a stale notice on a failed refresh", () => {
    const view = customerListView({
      pending: false,
      error: { message: "خطای شبکه" },
      count: 3,
    });
    expect(view.state).toBe("stale");
    expect(view.message).toBe("خطای شبکه");
  });

  it("carries no message on a settled success", () => {
    expect(
      customerListView({ pending: false, error: null, count: 1 }).message,
    ).toBeNull();
  });
});
