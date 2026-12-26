import { describe, expect, it } from "vitest";
import type {
  Coupon,
  CreateCouponValues,
  UpdateCouponValues,
} from "@/schemas/coupon";
import {
  applicablePlansLabel,
  buildCouponUpdatePayload,
  couponToFormValues,
  parseApplicablePlans,
  toUpdatePayload,
} from "./coupon-form";

const coupon: Coupon = {
  id: "c1",
  code: "SUMMER20",
  type: "percent",
  value: 20,
  maxUses: 100,
  usedCount: 3,
  expiresAt: "2027-01-01T08:30:00.000Z",
  applicablePlans: ["plus"],
  applicableToOrders: false,
  isActive: true,
};

const formValues: CreateCouponValues = {
  code: " SUMMER20 ",
  type: "percent",
  value: 20,
  maxUses: 100,
  expiresAt: "2027-01-01T08:30:00.000Z",
  applicablePlans: ["plus"],
  applicableToOrders: false,
  isActive: true,
};

describe("parseApplicablePlans", () => {
  it("keeps only real plan keys, deduplicated and in input order", () => {
    expect(parseApplicablePlans(["pro", "nope", "free", "pro", 3])).toEqual([
      "pro",
      "free",
    ]);
  });

  it("returns an empty array for anything that is not an array", () => {
    expect(parseApplicablePlans(undefined)).toEqual([]);
    expect(parseApplicablePlans("plus")).toEqual([]);
    expect(parseApplicablePlans(null)).toEqual([]);
  });
});

describe("applicablePlansLabel", () => {
  it("shows empty targeting explicitly as all plans", () => {
    expect(applicablePlansLabel([])).toBe("همه پلن‌ها");
    expect(applicablePlansLabel(null)).toBe("همه پلن‌ها");
  });

  it("labels every targeted plan in Persian", () => {
    expect(applicablePlansLabel(["plus", "free"])).toBe("پلاس، رایگان");
    expect(applicablePlansLabel(["pro"])).toBe("پرو");
  });
});

describe("couponToFormValues", () => {
  it("maps the editable fields and never carries usedCount", () => {
    const values = couponToFormValues(coupon);
    expect(values).toEqual({
      code: "SUMMER20",
      type: "percent",
      value: 20,
      maxUses: 100,
      expiresAt: "2027-01-01T08:30:00.000Z",
      applicablePlans: ["plus"],
      applicableToOrders: false,
      isActive: true,
    });
    expect("usedCount" in values).toBe(false);
  });

  it("maps null optional fields to undefined for the form", () => {
    const values = couponToFormValues({
      ...coupon,
      maxUses: null,
      expiresAt: null,
    });
    expect(values.maxUses).toBeUndefined();
    expect(values.expiresAt).toBeUndefined();
  });

  it("drops unknown plan keys coming from the server", () => {
    const values = couponToFormValues({
      ...coupon,
      applicablePlans: ["free", "nope"] as unknown as Coupon["applicablePlans"],
    });
    expect(values.applicablePlans).toEqual(["free"]);
  });
});

describe("buildCouponUpdatePayload", () => {
  it("trims the code and keeps the valid plan targeting", () => {
    const payload = buildCouponUpdatePayload("c1", formValues);
    expect(payload.code).toBe("SUMMER20");
    expect(payload.applicablePlans).toEqual(["plus"]);
    expect(payload.id).toBe("c1");
  });

  it("sends an emptied maxUses/expiresAt as null so they can be cleared", () => {
    const payload = buildCouponUpdatePayload("c1", {
      ...formValues,
      maxUses: undefined,
      expiresAt: undefined,
    });
    expect(payload.maxUses).toBeNull();
    expect(payload.expiresAt).toBeNull();
  });

  it("never carries usedCount into the update body", () => {
    const payload = buildCouponUpdatePayload("c1", formValues);
    expect(Object.keys(payload).sort()).toEqual([
      "applicablePlans",
      "applicableToOrders",
      "code",
      "expiresAt",
      "id",
      "isActive",
      "maxUses",
      "type",
      "value",
    ]);
  });
});

describe("toUpdatePayload", () => {
  it("drops undefined fields but keeps null (a real clear)", () => {
    expect(
      toUpdatePayload({ id: "c1", isActive: false, maxUses: null }),
    ).toEqual({ id: "c1", isActive: false, maxUses: null });
  });

  it("sanitizes the plan list before it reaches the DTO", () => {
    const payload = toUpdatePayload({
      id: "c1",
      applicablePlans: ["pro", "pro"],
    });
    expect(payload.applicablePlans).toEqual(["pro"]);
  });

  it("strips usedCount even if a caller sneaks it into the values", () => {
    const payload = toUpdatePayload({
      id: "c1",
      usedCount: 99,
    } as unknown as UpdateCouponValues);
    expect(payload).toEqual({ id: "c1" });
  });
});
