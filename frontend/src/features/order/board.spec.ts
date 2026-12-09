import { describe, it, expect } from "vitest";
import {
  BOARD_PAGE_LIMIT_MAX,
  filterOrders,
  groupCountsByStatus,
  orderStatusToTone,
  paginate,
  type BoardOrderLike,
} from "./board";

/**
 * Board logic pins: the pager math, the seven status counters and the
 * client-side filter mirror. All three fail quietly when wrong — a bad clamp
 * parks the pager off the list, a missing key blanks a summary badge, an
 * untrimmed query hides every row — so they are pinned here. Pure helpers
 * only, no DOM: see `CONVENTIONS-frontend.md`.
 */

const row = (over: Partial<BoardOrderLike> = {}): BoardOrderLike => ({
  id: "o1",
  orderNumber: "#1042",
  customerName: "زهرا",
  customerPhone: "09123456789",
  status: "pending",
  type: "dine_in",
  ...over,
});

describe("filterOrders", () => {
  it("returns an empty list untouched", () => {
    expect(
      filterOrders([], { status: "pending", type: "dine_in", query: "زهرا" }),
    ).toEqual([]);
  });

  it("returns every row when no filter is set", () => {
    const orders = [row(), row({ id: "o2", status: "ready" })];
    expect(filterOrders(orders, {})).toEqual(orders);
  });

  it("filters by status and by type", () => {
    const orders = [
      row({ id: "o1", status: "pending", type: "dine_in" }),
      row({ id: "o2", status: "ready", type: "delivery" }),
    ];
    expect(filterOrders(orders, { status: "ready" }).map((o) => o.id)).toEqual([
      "o2",
    ]);
    expect(
      filterOrders(orders, { type: "delivery" }).map((o) => o.id),
    ).toEqual(["o2"]);
    expect(
      filterOrders(orders, { status: "pending", type: "delivery" }),
    ).toEqual([]);
  });

  it("matches the query against the id, case-insensitively", () => {
    const orders = [row({ id: "ORD-7" }), row({ id: "o2" })];
    expect(filterOrders(orders, { query: "ord-7" }).map((o) => o.id)).toEqual([
      "ORD-7",
    ]);
  });

  it("trims the query before matching the customer name", () => {
    const orders = [row({ customerName: "زهرا" }), row({ customerName: "علی" })];
    expect(
      filterOrders(orders, { query: "  زهرا  " }).map((o) => o.customerName),
    ).toEqual(["زهرا"]);
  });

  it("matches a phone substring and the order number", () => {
    const orders = [
      row({ id: "o1", orderNumber: "#1042", customerPhone: "09123456789" }),
      row({ id: "o2", orderNumber: "#1043", customerPhone: "09331112233" }),
    ];
    expect(filterOrders(orders, { query: "0912" }).map((o) => o.id)).toEqual([
      "o1",
    ]);
    expect(filterOrders(orders, { query: "#1043" }).map((o) => o.id)).toEqual([
      "o2",
    ]);
  });

  it("combines status, type and query", () => {
    const orders = [
      row({ id: "o1", status: "pending", type: "dine_in" }),
      row({ id: "o2", status: "pending", type: "delivery" }),
    ];
    expect(
      filterOrders(orders, {
        status: "pending",
        type: "delivery",
        query: "o2",
      }).map((o) => o.id),
    ).toEqual(["o2"]);
  });
});

describe("groupCountsByStatus", () => {
  it("zero-fills all seven keys for an empty list", () => {
    expect(groupCountsByStatus([])).toEqual({
      pending: 0,
      confirmed: 0,
      preparing: 0,
      ready: 0,
      served: 0,
      completed: 0,
      cancelled: 0,
    });
  });

  it("counts every known status", () => {
    const orders = [
      row({ status: "pending" }),
      row({ status: "pending" }),
      row({ status: "confirmed" }),
      row({ status: "preparing" }),
      row({ status: "ready" }),
      row({ status: "served" }),
      row({ status: "completed" }),
      row({ status: "cancelled" }),
    ];
    expect(groupCountsByStatus(orders)).toEqual({
      pending: 2,
      confirmed: 1,
      preparing: 1,
      ready: 1,
      served: 1,
      completed: 1,
      cancelled: 1,
    });
  });

  it("ignores an unknown status but keeps all seven keys", () => {
    const counts = groupCountsByStatus([
      row({ status: "shipped" }),
      row({ status: "" }),
      row({ status: "pending" }),
    ]);
    expect(counts).toEqual({
      pending: 1,
      confirmed: 0,
      preparing: 0,
      ready: 0,
      served: 0,
      completed: 0,
      cancelled: 0,
    });
  });
});

describe("paginate", () => {
  it("parks an empty list on the first page", () => {
    expect(paginate(0, 1, 10)).toEqual({
      totalPages: 1,
      safePage: 1,
      offset: 0,
    });
  });

  it("computes pages and offsets", () => {
    expect(paginate(20, 1, 10)).toEqual({
      totalPages: 2,
      safePage: 1,
      offset: 0,
    });
    expect(paginate(20, 2, 10)).toEqual({
      totalPages: 2,
      safePage: 2,
      offset: 10,
    });
  });

  it("clamps a page above the last page and below the first", () => {
    expect(paginate(95, 99, 10)).toEqual({
      totalPages: 10,
      safePage: 10,
      offset: 90,
    });
    expect(paginate(95, 0, 10).safePage).toBe(1);
    expect(paginate(95, -3, 10)).toEqual({
      totalPages: 10,
      safePage: 1,
      offset: 0,
    });
  });

  it("clamps the limit to the backend maximum", () => {
    expect(paginate(1000, 1, BOARD_PAGE_LIMIT_MAX * 5)).toEqual({
      totalPages: Math.ceil(1000 / BOARD_PAGE_LIMIT_MAX),
      safePage: 1,
      offset: 0,
    });
    expect(
      paginate(1000, 2, BOARD_PAGE_LIMIT_MAX * 5).offset,
    ).toBe(BOARD_PAGE_LIMIT_MAX);
  });

  it("treats a nonsense limit as a single row per page", () => {
    expect(paginate(25, 1, 0)).toEqual({
      totalPages: 25,
      safePage: 1,
      offset: 0,
    });
  });
});

describe("orderStatusToTone", () => {
  it.each([
    ["pending", "neutral"],
    ["confirmed", "info"],
    ["preparing", "warning"],
    ["ready", "success"],
    ["served", "success"],
    ["completed", "success"],
    ["cancelled", "danger"],
  ])("maps %s -> %s", (status, tone) => {
    expect(orderStatusToTone(status)).toBe(tone);
  });

  it("falls back to info for unknown statuses", () => {
    expect(orderStatusToTone("shipped")).toBe("info");
    expect(orderStatusToTone("")).toBe("info");
  });
});
