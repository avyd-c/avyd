import { describe, it, expect } from "vitest";
import { createCheckoutSchema } from "./schemas";
import { publicStrings } from "@/features/i18n/public-strings";

describe("createCheckoutSchema", () => {
  const s = publicStrings("fa");
  const schema = createCheckoutSchema(s);

  const base = {
    table: "",
    customerName: "علی",
    customerPhone: "",
    notes: "",
    discountCode: "",
  };

  it("accepts a dine_in order with a table", () => {
    expect(
      schema.safeParse({ ...base, type: "dine_in", table: "5" }).success,
    ).toBe(true);
  });

  it("accepts a takeaway order without a table", () => {
    expect(
      schema.safeParse({ ...base, type: "takeaway", table: "" }).success,
    ).toBe(true);
  });

  it("rejects a delivery order (not offered in public checkout)", () => {
    expect(
      schema.safeParse({ ...base, type: "delivery", table: "" }).success,
    ).toBe(false);
  });

  it("accepts an empty phone (optional) and a valid phone", () => {
    expect(
      schema.safeParse({
        ...base,
        type: "takeaway",
        customerPhone: "",
      }).success,
    ).toBe(true);
    expect(
      schema.safeParse({
        ...base,
        type: "takeaway",
        customerPhone: "09123456789",
      }).success,
    ).toBe(true);
  });

  it("rejects an invalid phone number", () => {
    expect(
      schema.safeParse({
        ...base,
        type: "takeaway",
        customerPhone: "123",
      }).success,
    ).toBe(false);
  });

  it("requires a table for dine_in", () => {
    expect(
      schema.safeParse({ ...base, type: "dine_in", table: "" }).success,
    ).toBe(false);
    expect(
      schema.safeParse({ ...base, type: "dine_in", table: "   " }).success,
    ).toBe(false);
  });

  // #197: the promo code is optional, capped at the backend's 40 chars.
  it("accepts an optional discount code and rejects one over 40 chars", () => {
    expect(
      schema.safeParse({ ...base, type: "takeaway", discountCode: "AVID10" })
        .success,
    ).toBe(true);
    expect(
      schema.safeParse({
        ...base,
        type: "takeaway",
        discountCode: "x".repeat(41),
      }).success,
    ).toBe(false);
  });
});
