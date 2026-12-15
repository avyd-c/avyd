import { describe, expect, it } from "vitest";
import {
  MAX_RATE_PERCENT,
  RATE_BASIS_POINTS,
  basisPointsToPercent,
  parsePercentInput,
  percentToBasisPoints,
} from "./rates";

/**
 * #312: the profile rate controls are percent, the wire is basis points.
 * Blank must stay "not sent" - a "" reaching the multipart body becomes 0 and
 * clears the stored rate.
 */

describe("parsePercentInput", () => {
  it("reads blank as 'not sent'", () => {
    expect(parsePercentInput("")).toBeUndefined();
    expect(parsePercentInput("   ")).toBeUndefined();
    expect(parsePercentInput(undefined)).toBeUndefined();
    expect(parsePercentInput(null)).toBeUndefined();
  });

  it("reads Latin and Persian digits", () => {
    expect(parsePercentInput("10")).toBe(10);
    expect(parsePercentInput("۱۰")).toBe(10);
    expect(parsePercentInput("١٠")).toBe(10);
    expect(parsePercentInput("10.5")).toBe(10.5);
    expect(parsePercentInput(9)).toBe(9);
  });

  it("rejects out-of-range and non-numeric text", () => {
    expect(parsePercentInput("101")).toBeNull();
    expect(parsePercentInput("-1")).toBeNull();
    expect(parsePercentInput("abc")).toBeNull();
    expect(parsePercentInput(MAX_RATE_PERCENT + 1)).toBeNull();
  });
});

describe("percentToBasisPoints", () => {
  it("converts percent to the wire unit", () => {
    expect(percentToBasisPoints("10")).toBe(1000);
    expect(percentToBasisPoints("۱۲.۳۴")).toBe(1234);
    expect(percentToBasisPoints(0)).toBe(0);
    expect(percentToBasisPoints("100")).toBe(RATE_BASIS_POINTS);
  });

  it("omits blank and invalid controls instead of sending zero", () => {
    expect(percentToBasisPoints("")).toBeUndefined();
    expect(percentToBasisPoints(undefined)).toBeUndefined();
    expect(percentToBasisPoints("abc")).toBeUndefined();
    expect(percentToBasisPoints("101")).toBeUndefined();
  });
});

describe("basisPointsToPercent", () => {
  it("renders the stored rate as the form's percent text", () => {
    expect(basisPointsToPercent(1000)).toBe("10");
    expect(basisPointsToPercent(1050)).toBe("10.5");
    expect(basisPointsToPercent(0)).toBe("0");
  });

  it("clamps and tolerates nothing", () => {
    expect(basisPointsToPercent(20000)).toBe("100");
    expect(basisPointsToPercent(-5)).toBe("0");
    expect(basisPointsToPercent(undefined)).toBeUndefined();
    expect(basisPointsToPercent(Number.NaN)).toBeUndefined();
  });
});
