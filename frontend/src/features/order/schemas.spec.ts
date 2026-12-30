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
    tip: "",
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

  // #205: delivery is part of ORDER_TYPES, so the default checkout offers it;
  // the business config is what removes it (see the allowed-types block below).
  it("accepts a delivery order without a table", () => {
    expect(
      schema.safeParse({ ...base, type: "delivery", table: "" }).success,
    ).toBe(true);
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

  it("accepts an empty or omitted customer name and still caps it at 80 chars", () => {
    expect(
      schema.safeParse({ ...base, type: "takeaway", customerName: "" }).success,
    ).toBe(true);
    expect(
      schema.safeParse({
        table: "",
        type: "takeaway",
        customerPhone: "",
        notes: "",
        discountCode: "",
        tip: "",
      }).success,
    ).toBe(true);
    expect(
      schema.safeParse({
        ...base,
        type: "takeaway",
        customerName: "ا".repeat(80),
      }).success,
    ).toBe(true);
    expect(
      schema.safeParse({
        ...base,
        type: "takeaway",
        customerName: "ا".repeat(81),
      }).success,
    ).toBe(false);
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

  // #309: the tip is optional but has to be a whole amount the server accepts.
  it("accepts a blank or Persian-digit tip and rejects an invalid one", () => {
    expect(
      schema.safeParse({ ...base, type: "takeaway", tip: "" }).success,
    ).toBe(true);
    expect(
      schema.safeParse({ ...base, type: "takeaway", tip: "۱۵۰۰" }).success,
    ).toBe(true);
    expect(
      schema.safeParse({ ...base, type: "takeaway", tip: "-1" }).success,
    ).toBe(false);
    expect(
      schema.safeParse({ ...base, type: "takeaway", tip: "1.5" }).success,
    ).toBe(false);
  });

  // #205: the business config narrows the enum. A disabled type is rejected
  // even though the default schema accepts it.
  describe("allowedTypes (#205)", () => {
    it("rejects a type the business disabled", () => {
      const narrowed = createCheckoutSchema(s, ["dine_in", "takeaway"]);
      expect(
        narrowed.safeParse({ ...base, type: "delivery", table: "" }).success,
      ).toBe(false);
      expect(
        narrowed.safeParse({ ...base, type: "takeaway", table: "" }).success,
      ).toBe(true);
    });

    it("still requires a table for dine_in and not for delivery", () => {
      const deliveryOnly = createCheckoutSchema(s, ["delivery"]);
      expect(
        deliveryOnly.safeParse({ ...base, type: "delivery", table: "" }).success,
      ).toBe(true);
      // dine_in is not offered at all when the business disabled it.
      expect(
        deliveryOnly.safeParse({ ...base, type: "dine_in", table: "5" }).success,
      ).toBe(false);

      const dineInOnly = createCheckoutSchema(s, ["dine_in"]);
      expect(
        dineInOnly.safeParse({ ...base, type: "dine_in", table: "" }).success,
      ).toBe(false);
      expect(
        dineInOnly.safeParse({ ...base, type: "dine_in", table: "5" }).success,
      ).toBe(true);
    });
  });
});
