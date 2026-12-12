import { describe, expect, it } from "vitest";
import {
  parseStoredOrders,
  readOrders,
  readOrdersFrom,
} from "./order-store";

/**
 * Guest order history read path (#124).
 *
 * A storage failure must be reported, not swallowed into an empty history:
 * `/orders` renders "no orders" for `[]`, so a blocked `localStorage` used to
 * look like the customer had never ordered. Pure helpers only: the storage is
 * injected, no `window` and no DOM.
 */

function rawOrder(id: string, createdAt: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    orderNumber: `A-${id}`,
    slug: "menu",
    lang: "fa",
    total: 100,
    createdAt,
    theme: "classic",
    ...extra,
  };
}

function storageWith(raw: string | null) {
  return { getItem: () => raw };
}

describe("parseStoredOrders", () => {
  it("reads a missing payload as no history", () => {
    expect(parseStoredOrders(null)).toEqual([]);
    expect(parseStoredOrders("")).toEqual([]);
  });

  it("reads malformed JSON as no history", () => {
    expect(parseStoredOrders("{not json")).toEqual([]);
  });

  it("reads a non-array payload as no history", () => {
    expect(parseStoredOrders(JSON.stringify({ id: "1" }))).toEqual([]);
  });

  it("drops invalid entries and sorts newest first", () => {
    const raw = JSON.stringify([
      rawOrder("old", "2026-01-01T00:00:00.000Z"),
      null,
      "nope",
      { nope: true },
      rawOrder("new", "2026-02-01T00:00:00.000Z"),
    ]);

    expect(parseStoredOrders(raw).map((o) => o.id)).toEqual(["new", "old"]);
  });

  it("coerces fields of a hand-edited entry", () => {
    const raw = JSON.stringify([
      { id: "x", total: "250", theme: "bogus", createdAt: "not a date" },
    ]);

    const [order] = parseStoredOrders(raw);
    expect(order).toMatchObject({
      id: "x",
      orderNumber: "",
      total: 250,
      theme: "classic",
    });
  });
});

describe("readOrdersFrom", () => {
  it("returns the parsed history with no error", () => {
    const result = readOrdersFrom(
      storageWith(
        JSON.stringify([rawOrder("1", "2026-01-01T00:00:00.000Z")])
      )
    );

    expect(result.error).toBeNull();
    expect(result.orders.map((o) => o.id)).toEqual(["1"]);
  });

  it("reports a storage failure instead of an empty history", () => {
    const blocked = {
      getItem: () => {
        throw new Error("SecurityError: localStorage is blocked");
      },
    };

    expect(readOrdersFrom(blocked)).toEqual({
      orders: [],
      error: "storage-unavailable",
    });
  });

  it("never leaks a partial history when the read throws", () => {
    let calls = 0;
    const flaky = {
      getItem: () => {
        calls += 1;
        throw new Error("denied");
      },
    };

    const result = readOrdersFrom(flaky);
    expect(calls).toBe(1);
    expect(result.orders).toEqual([]);
  });
});

describe("readOrders", () => {
  it("reads as an empty history without a window (SSR)", () => {
    expect(readOrders()).toEqual({ orders: [], error: null });
  });
});
