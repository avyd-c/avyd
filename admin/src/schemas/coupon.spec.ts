import { describe, expect, it } from "vitest";
import {
  createCouponSchema,
  editCouponSchema,
  updateCouponSchema,
} from "./coupon";

const base = { code: "SUMMER20", type: "percent" as const, value: 20 };

describe("createCouponSchema", () => {
  it("accepts a missing, null or future expiry", () => {
    const future = new Date(Date.now() + 86_400_000).toISOString();
    expect(createCouponSchema.safeParse(base).success).toBe(true);
    expect(createCouponSchema.safeParse({ ...base, expiresAt: null }).success).toBe(
      true,
    );
    expect(
      createCouponSchema.safeParse({ ...base, expiresAt: future }).success,
    ).toBe(true);
  });

  it("rejects an expiry in the past with a Persian, field-linked message", () => {
    const past = new Date(Date.now() - 86_400_000).toISOString();
    const res = createCouponSchema.safeParse({ ...base, expiresAt: past });
    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.error.issues[0].path).toEqual(["expiresAt"]);
      expect(res.error.issues[0].message).toBe("تاریخ انقضا نباید در گذشته باشد");
    }
  });

  it("rejects an invalid maxUses instead of turning it into unlimited", () => {
    const zero = createCouponSchema.safeParse({ ...base, maxUses: 0 });
    expect(zero.success).toBe(false);
    if (!zero.success) {
      expect(zero.error.issues[0].path).toEqual(["maxUses"]);
      expect(zero.error.issues[0].message).toBe("سقف استفاده باید حداقل ۱ باشد");
    }

    const fraction = createCouponSchema.safeParse({ ...base, maxUses: 1.5 });
    expect(fraction.success).toBe(false);
    if (!fraction.success) {
      expect(fraction.error.issues[0].message).toBe(
        "سقف استفاده باید عدد صحیح باشد",
      );
    }
  });

  it("accepts an emptied maxUses (undefined and null)", () => {
    expect(
      createCouponSchema.safeParse({ ...base, maxUses: undefined }).success,
    ).toBe(true);
    expect(createCouponSchema.safeParse({ ...base, maxUses: null }).success).toBe(
      true,
    );
  });

  it("asks for a number in Persian when value is empty", () => {
    const res = createCouponSchema.safeParse({ code: "X", type: "percent" });
    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.error.issues[0].path).toEqual(["value"]);
      expect(res.error.issues[0].message).toBe("مقدار باید عدد باشد");
    }
  });

  it("trims the code", () => {
    const res = createCouponSchema.safeParse({ ...base, code: "  ABC  " });
    expect(res.success).toBe(true);
    if (res.success) expect(res.data.code).toBe("ABC");
  });
});

describe("editCouponSchema", () => {
  it("keeps an already-expired coupon editable", () => {
    const past = new Date(Date.now() - 86_400_000).toISOString();
    const res = editCouponSchema.safeParse({ ...base, expiresAt: past });
    expect(res.success).toBe(true);
  });
});

describe("updateCouponSchema", () => {
  it("accepts a partial body and keeps null as an explicit clear", () => {
    const res = updateCouponSchema.safeParse({
      id: "c1",
      maxUses: null,
      expiresAt: null,
    });
    expect(res.success).toBe(true);
    if (res.success) {
      expect(res.data).toEqual({ id: "c1", maxUses: null, expiresAt: null });
    }
  });

  it("strips usedCount: it is not part of the update DTO", () => {
    const res = updateCouponSchema.safeParse({ id: "c1", usedCount: 99 });
    expect(res.success).toBe(true);
    if (res.success) expect(res.data).toEqual({ id: "c1" });
  });

  it("requires an id", () => {
    expect(updateCouponSchema.safeParse({ isActive: false }).success).toBe(false);
  });
});
