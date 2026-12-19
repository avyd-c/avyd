import { describe, expect, it } from "vitest";
import { updatePlanSchema } from "./plan";

const base = {
  id: "3f1a6c2e-8b4d-4c9a-9e7f-2d5b8a1c4e6f",
  name: "پلن پلاس",
  description: "پلن میانی برای کسب‌وکارهای در حال رشد",
  price: 450_000,
  isActive: true,
};

describe("updatePlanSchema", () => {
  it("accepts a valid plan and coerces a numeric string price", () => {
    expect(updatePlanSchema.safeParse(base).success).toBe(true);

    const res = updatePlanSchema.safeParse({ ...base, price: "450000" });
    expect(res.success).toBe(true);
    if (res.success) expect(res.data.price).toBe(450_000);
  });

  it("accepts both ends of the backend price range", () => {
    expect(updatePlanSchema.safeParse({ ...base, price: 0 }).success).toBe(true);
    expect(
      updatePlanSchema.safeParse({ ...base, price: 200_000_000 }).success,
    ).toBe(true);
  });

  it("asks for a number in Persian when the price is emptied", () => {
    const res = updatePlanSchema.safeParse({ ...base, price: undefined });
    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.error.issues[0].path).toEqual(["price"]);
      expect(res.error.issues[0].message).toBe("قیمت باید عدد باشد");
    }
  });

  it("asks for a number in Persian when the price is not numeric", () => {
    const res = updatePlanSchema.safeParse({ ...base, price: "abc" });
    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.error.issues[0].path).toEqual(["price"]);
      expect(res.error.issues[0].message).toBe("قیمت باید عدد باشد");
    }
  });

  it("rejects a negative price", () => {
    const res = updatePlanSchema.safeParse({ ...base, price: -1 });
    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.error.issues[0].message).toBe("قیمت نمی‌تواند منفی باشد");
    }
  });

  it("rejects a price above the backend ceiling", () => {
    const res = updatePlanSchema.safeParse({ ...base, price: 200_000_001 });
    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.error.issues[0].message).toBe(
        "قیمت حداکثر ۲۰۰٬۰۰۰٬۰۰۰ تومان است",
      );
    }
  });

  it("rejects a fractional price", () => {
    const res = updatePlanSchema.safeParse({ ...base, price: 1.5 });
    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.error.issues[0].message).toBe("قیمت باید عدد صحیح باشد");
    }
  });

  it("bounds the name and description the backend also bounds", () => {
    const shortName = updatePlanSchema.safeParse({ ...base, name: "پ" });
    expect(shortName.success).toBe(false);
    if (!shortName.success) {
      expect(shortName.error.issues[0].message).toBe(
        "نام پلن باید حداقل ۲ کاراکتر باشد",
      );
    }

    const longName = updatePlanSchema.safeParse({
      ...base,
      name: "x".repeat(41),
    });
    expect(longName.success).toBe(false);
    if (!longName.success) {
      expect(longName.error.issues[0].message).toBe(
        "نام پلن باید حداکثر ۴۰ کاراکتر باشد",
      );
    }

    const longDescription = updatePlanSchema.safeParse({
      ...base,
      description: "x".repeat(301),
    });
    expect(longDescription.success).toBe(false);
    if (!longDescription.success) {
      expect(longDescription.error.issues[0].message).toBe(
        "توضیحات باید حداکثر ۳۰۰ کاراکتر باشد",
      );
    }
  });

  it("accepts an empty description", () => {
    expect(
      updatePlanSchema.safeParse({ ...base, description: "" }).success,
    ).toBe(true);
  });

  it("requires an id", () => {
    const res = updatePlanSchema.safeParse({ ...base, id: "" });
    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.error.issues[0].message).toBe("شناسه پلن نامعتبر است");
    }
  });

  it("rejects a non-boolean isActive", () => {
    const res = updatePlanSchema.safeParse({ ...base, isActive: "true" });
    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.error.issues[0].path).toEqual(["isActive"]);
    }
  });

  it("strips fields outside AdminUpdatePlanDto", () => {
    const res = updatePlanSchema.safeParse({
      ...base,
      key: "plus",
      sortOrder: 2,
      limits: { menus: 10 },
    });
    expect(res.success).toBe(true);
    if (res.success) expect(res.data).toEqual(base);
  });
});
