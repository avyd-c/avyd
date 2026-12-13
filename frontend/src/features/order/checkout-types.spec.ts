import { describe, expect, it } from "vitest";
import { checkoutTypesFor } from "./checkout-types";
import { ORDER_TYPES } from "./constants";

describe("checkoutTypesFor", () => {
  it("offers every type when the business block is absent (old cached menu)", () => {
    expect(checkoutTypesFor(undefined)).toEqual([...ORDER_TYPES]);
    expect(checkoutTypesFor(null)).toEqual([...ORDER_TYPES]);
    expect(checkoutTypesFor({})).toEqual([...ORDER_TYPES]);
  });

  it("offers every type when the config is empty (empty config is permissive)", () => {
    expect(checkoutTypesFor({ orderTypes: [] })).toEqual([...ORDER_TYPES]);
  });

  it("offers only the configured types, in canonical order", () => {
    expect(checkoutTypesFor({ orderTypes: ["delivery", "dine_in"] })).toEqual([
      "dine_in",
      "delivery",
    ]);
    expect(checkoutTypesFor({ orderTypes: ["takeaway"] })).toEqual([
      "takeaway",
    ]);
  });

  it("never offers a type the business disabled", () => {
    const offered = checkoutTypesFor({ orderTypes: ["takeaway"] });
    expect(offered).not.toContain("dine_in");
    expect(offered).not.toContain("delivery");
  });

  it("ignores values outside the order-type vocabulary", () => {
    expect(checkoutTypesFor({ orderTypes: ["telepathy", "takeaway"] })).toEqual([
      "takeaway",
    ]);
  });

  it("returns no type when the config names nothing the checkout knows", () => {
    expect(checkoutTypesFor({ orderTypes: ["telepathy"] })).toEqual([]);
  });
});
