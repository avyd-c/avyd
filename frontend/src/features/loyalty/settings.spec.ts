import { describe, expect, it } from "vitest";
import {
  LOYALTY_EXPIRY_DAYS_MAX,
  LOYALTY_REDEMPTION_VALUE_MAX,
  buildLoyaltyPayload,
  loyaltySettingsDefaults,
  loyaltySettingsSchema,
  parseBoundedIntInput,
} from "./settings";

describe("parseBoundedIntInput", () => {
  it("reads blank as 'not sent'", () => {
    expect(parseBoundedIntInput("", 0, 10)).toBeUndefined();
    expect(parseBoundedIntInput("   ", 0, 10)).toBeUndefined();
    expect(parseBoundedIntInput(undefined, 0, 10)).toBeUndefined();
    expect(parseBoundedIntInput(null, 0, 10)).toBeUndefined();
  });

  it("keeps zero, which is a real setting", () => {
    expect(parseBoundedIntInput("0", 0, 10)).toBe(0);
    expect(parseBoundedIntInput(0, 0, 10)).toBe(0);
  });

  it("reads Persian and Arabic-Indic digits", () => {
    expect(parseBoundedIntInput("۱۲", 0, 100)).toBe(12);
    expect(parseBoundedIntInput("١٢", 0, 100)).toBe(12);
    expect(parseBoundedIntInput("1,000", 0, 10000)).toBe(1000);
  });

  it("rejects fractions, negatives and out-of-range values", () => {
    expect(parseBoundedIntInput("1.5", 0, 10)).toBeNull();
    expect(parseBoundedIntInput(-1, 0, 10)).toBeNull();
    expect(parseBoundedIntInput(11, 0, 10)).toBeNull();
    expect(parseBoundedIntInput("abc", 0, 10)).toBeNull();
  });
});

describe("loyaltySettingsSchema", () => {
  const valid = {
    loyaltyEnabled: true,
    loyaltyEarnRate: "1",
    loyaltyRedemptionValue: 2,
    loyaltyExpiryDays: 30,
  };

  it("accepts a full config and an all-blank numeric one", () => {
    expect(loyaltySettingsSchema.safeParse(valid).success).toBe(true);
    expect(
      loyaltySettingsSchema.safeParse({ loyaltyEnabled: false }).success,
    ).toBe(true);
  });

  it("bounds every numeric control like the backend DTO", () => {
    for (const bad of [
      { loyaltyEarnRate: "101" },
      { loyaltyRedemptionValue: LOYALTY_REDEMPTION_VALUE_MAX + 1 },
      { loyaltyExpiryDays: LOYALTY_EXPIRY_DAYS_MAX + 1 },
      { loyaltyExpiryDays: -1 },
      { loyaltyRedemptionValue: 1.5 },
    ]) {
      const result = loyaltySettingsSchema.safeParse({ ...valid, ...bad });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0]?.message).toMatch(/[۰-۹0-9]/);
      }
    }
  });
});

describe("loyaltySettingsDefaults", () => {
  it("maps the stored row into the controls", () => {
    expect(
      loyaltySettingsDefaults({
        loyaltyEnabled: true,
        loyaltyEarnRate: 250,
        loyaltyRedemptionValue: 2,
        loyaltyExpiryDays: 30,
      }),
    ).toEqual({
      loyaltyEnabled: true,
      loyaltyEarnRate: "2.5",
      loyaltyRedemptionValue: 2,
      loyaltyExpiryDays: 30,
    });
  });

  it("leaves unset numerics blank so a save never clears them", () => {
    expect(loyaltySettingsDefaults(null)).toEqual({
      loyaltyEnabled: false,
      loyaltyEarnRate: undefined,
      loyaltyRedemptionValue: undefined,
      loyaltyExpiryDays: undefined,
    });
  });
});

describe("buildLoyaltyPayload", () => {
  it("converts the percent control to basis points", () => {
    expect(
      buildLoyaltyPayload({
        loyaltyEnabled: true,
        loyaltyEarnRate: "1.5",
        loyaltyRedemptionValue: 2,
        loyaltyExpiryDays: 30,
      }),
    ).toEqual({
      loyaltyEnabled: true,
      loyaltyEarnRate: 150,
      loyaltyRedemptionValue: 2,
      loyaltyExpiryDays: 30,
    });
  });

  it("omits blank numerics but keeps an explicit zero", () => {
    expect(
      buildLoyaltyPayload({
        loyaltyEnabled: false,
        loyaltyEarnRate: "",
        loyaltyRedemptionValue: 0,
        loyaltyExpiryDays: undefined,
      }),
    ).toEqual({
      loyaltyEnabled: false,
      loyaltyRedemptionValue: 0,
    });
  });
});
