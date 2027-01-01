import { describe, expect, it } from "vitest";
import {
  createInventoryItemSchema,
  importInventoryRowSchema,
  updateInventoryItemSchema,
} from "./schemas";

/**
 * Item-schema pins: a one-letter name is a name (trimmed, never blank), the
 * unit is required, and an untouched warning threshold is omitted
 * (`undefined`) while an entered zero — Persian or Latin — survives as `0`.
 */

const create = (over: Record<string, unknown> = {}) => ({
  name: "آرد",
  unit: "kg",
  ...over,
});

describe("createInventoryItemSchema name", () => {
  it("rejects a whitespace-only name after trimming", () => {
    const result = createInventoryItemSchema.safeParse(create({ name: "   " }));
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.map((i) => i.path.join("."))).toContain("name");
      expect(result.error.issues.map((i) => i.message)).toContain(
        "نام کالا را وارد کنید",
      );
    }
  });

  it("accepts a one-letter name and trims surrounding space", () => {
    const result = createInventoryItemSchema.safeParse(create({ name: " آ " }));
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.name).toBe("آ");
  });

  it("rejects a missing unit", () => {
    const result = createInventoryItemSchema.safeParse({ name: "آرد" });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.map((i) => i.path.join("."))).toContain("unit");
    }
  });
});

describe("createInventoryItemSchema minStock", () => {
  it("omits an untouched threshold so the server default applies", () => {
    for (const minStock of ["", "   ", null, undefined, Number.NaN]) {
      const result = createInventoryItemSchema.safeParse(create({ minStock }));
      expect(result.success).toBe(true);
      if (result.success) expect(result.data.minStock).toBeUndefined();
    }
    const omitted = createInventoryItemSchema.safeParse(create());
    expect(omitted.success).toBe(true);
    if (omitted.success) expect(omitted.data.minStock).toBeUndefined();
  });

  it("keeps an entered zero, Persian or Latin", () => {
    for (const minStock of [0, "0", "۰"]) {
      const result = createInventoryItemSchema.safeParse(create({ minStock }));
      expect(result.success).toBe(true);
      if (result.success) expect(result.data.minStock).toBe(0);
    }
  });

  it("reads Persian digits with the Arabic decimal separator", () => {
    // ۲٫۵ — the separator is U+066B, written as an escape on purpose.
    const result = createInventoryItemSchema.safeParse(
      create({ minStock: "۲\u066B۵" }),
    );
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.minStock).toBe(2.5);

    const latin = createInventoryItemSchema.safeParse(create({ minStock: "2.5" }));
    expect(latin.success).toBe(true);
    if (latin.success) expect(latin.data.minStock).toBe(2.5);
  });

  it("rejects a negative threshold", () => {
    for (const minStock of [-1, "-1", "-۱"]) {
      const result = createInventoryItemSchema.safeParse(create({ minStock }));
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues.map((i) => i.message)).toContain(
          "حد هشدار موجودی منفی نباشد",
        );
      }
    }
  });

  it("preserves the empty description default", () => {
    const result = createInventoryItemSchema.safeParse(create());
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.description).toBe("");
  });
});

describe("update and import item names", () => {
  it("rejects a blank name with the same message, accepts one letter", () => {
    const update = updateInventoryItemSchema.safeParse({
      itemId: "i1",
      name: "  ",
    });
    expect(update.success).toBe(false);
    if (!update.success) {
      expect(update.error.issues.map((i) => i.message)).toContain(
        "نام کالا را وارد کنید",
      );
    }
    expect(
      updateInventoryItemSchema.safeParse({ itemId: "i1", name: "ش" }).success,
    ).toBe(true);

    const row = importInventoryRowSchema.safeParse({ name: " ", unit: "kg" });
    expect(row.success).toBe(false);
    if (!row.success) {
      expect(row.error.issues.map((i) => i.message)).toContain(
        "نام کالا را وارد کنید",
      );
    }
    expect(importInventoryRowSchema.safeParse({ name: "ش", unit: "kg" }).success).toBe(
      true,
    );
  });
});
