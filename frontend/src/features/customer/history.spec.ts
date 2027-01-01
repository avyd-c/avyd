import { describe, expect, it } from "vitest";
import {
  normalizeCustomerOrder,
  orderPaymentLabel,
  readCustomerOrdersPage,
} from "./history";

describe("normalizeCustomerOrder", () => {
  it("reads the summary fields and prefers _id", () => {
    expect(
      normalizeCustomerOrder({
        _id: "o-1",
        id: "other",
        orderNumber: "A-1001",
        status: "completed",
        type: "dine_in",
        total: 250000,
        paymentMethod: "credit",
        items: [{}, {}],
        createdAt: "2026-01-01T00:00:00.000Z",
      }),
    ).toEqual({
      id: "o-1",
      orderNumber: "A-1001",
      status: "completed",
      type: "dine_in",
      total: 250000,
      paymentMethod: "credit",
      itemsCount: 2,
      createdAt: "2026-01-01T00:00:00.000Z",
    });
  });

  it("tolerates legacy rows: id only, no items, no payment method", () => {
    expect(normalizeCustomerOrder({ id: "o-2", total: "x" })).toEqual({
      id: "o-2",
      orderNumber: "",
      status: "",
      type: "",
      total: 0,
      paymentMethod: null,
      itemsCount: 0,
      createdAt: "",
    });
  });

  it("drops rows with no id at all", () => {
    expect(normalizeCustomerOrder({ orderNumber: "A-1" })).toBeNull();
    expect(normalizeCustomerOrder(null)).toBeNull();
    expect(normalizeCustomerOrder("o-1")).toBeNull();
  });
});

describe("readCustomerOrdersPage", () => {
  it("reads the page and the server total from meta", () => {
    const page = readCustomerOrdersPage({
      data: [{ _id: "o-1" }, { orderNumber: "no-id" }, { _id: "o-2" }],
      meta: { total: 42 },
    });
    expect(page.items.map((o) => o.id)).toEqual(["o-1", "o-2"]);
    expect(page.total).toBe(42);
  });

  it("tolerates a malformed payload", () => {
    expect(readCustomerOrdersPage(undefined)).toEqual({ items: [], total: 0 });
    expect(readCustomerOrdersPage({ data: "nope" })).toEqual({
      items: [],
      total: 0,
    });
  });
});

describe("orderPaymentLabel", () => {
  it("names the tender methods, credit as the debt it is", () => {
    expect(orderPaymentLabel("credit")).toContain("اعتباری");
    expect(orderPaymentLabel("cash")).toBe("نقدی");
    expect(orderPaymentLabel("card")).toBe("کارت بانکی");
    expect(orderPaymentLabel(null)).toBe("—");
    expect(orderPaymentLabel("bitcoin")).toBe("—");
  });
});
