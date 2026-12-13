import { describe, expect, it } from "vitest";
import {
  customerNotesSchema,
  customerProfileMode,
  customerProfileSchema,
} from "./schemas";

describe("customerProfileMode", () => {
  it("routes the create form's empty id to create", () => {
    expect(customerProfileMode("")).toEqual({ mode: "create" });
    expect(customerProfileMode(undefined)).toEqual({ mode: "create" });
  });

  it("routes a real id to update with the narrowed id", () => {
    expect(customerProfileMode("c-1")).toEqual({ mode: "update", id: "c-1" });
  });
});

describe("customerProfileSchema", () => {
  it("keeps an empty id so the form can choose create", () => {
    const values = customerProfileSchema.parse({
      id: "",
      name: "سارا",
      phone: "09123456789",
    });
    expect(values.id).toBe("");
    expect(customerProfileMode(values.id).mode).toBe("create");
  });

  it("keeps the id on edit", () => {
    const values = customerProfileSchema.parse({
      id: "c-1",
      name: "سارا",
      phone: "09123456789",
    });
    expect(customerProfileMode(values.id)).toEqual({
      mode: "update",
      id: "c-1",
    });
  });

  it("folds +98, 0098 and Persian digits to the canonical phone", () => {
    for (const phone of [
      "+989123456789",
      "00989123456789",
      "۰۹۱۲۳۴۵۶۷۸۹",
      "0912 345 6789",
    ]) {
      expect(
        customerProfileSchema.parse({ name: "سارا", phone }).phone,
      ).toBe("09123456789");
    }
  });

  it("rejects an invalid phone with a Persian message", () => {
    const result = customerProfileSchema.safeParse({
      name: "سارا",
      phone: "12345",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0].message).toContain("شماره موبایل");
    }
  });

  it("trims the name and rejects a one-character one", () => {
    expect(
      customerProfileSchema.parse({ name: "  سارا  ", phone: "09123456789" })
        .name,
    ).toBe("سارا");
    expect(
      customerProfileSchema.safeParse({ name: "س", phone: "09123456789" })
        .success,
    ).toBe(false);
  });
});

describe("customerNotesSchema", () => {
  it("accepts exactly 1000 characters and rejects 1001", () => {
    const atLimit = customerNotesSchema.safeParse({
      notes: "ا".repeat(1000),
      preferences: "",
    });
    expect(atLimit.success).toBe(true);

    const overLimit = customerNotesSchema.safeParse({
      notes: "ا".repeat(1001),
      preferences: "",
    });
    expect(overLimit.success).toBe(false);
  });

  it("accepts only JSON-object preferences text", () => {
    expect(
      customerNotesSchema.safeParse({
        notes: "",
        preferences: '{"tags": ["وفادار"]}',
      }).success,
    ).toBe(true);
    expect(
      customerNotesSchema.safeParse({ notes: "", preferences: "{broken" })
        .success,
    ).toBe(false);
    expect(
      customerNotesSchema.safeParse({ notes: "", preferences: "[1, 2]" })
        .success,
    ).toBe(false);
  });
});
