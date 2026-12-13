import { describe, expect, it } from "vitest";
import {
  isValidWorkingHoursRange,
  methodsToForm,
  workingHoursToForm,
} from "./business-config";
import { orderingMethodValues, paymentMethodValues } from "./schemas";

describe("isValidWorkingHoursRange", () => {
  it("accepts a same-day and a cross-midnight range", () => {
    expect(isValidWorkingHoursRange("09:00-18:00")).toBe(true);
    expect(isValidWorkingHoursRange("18:00-02:00")).toBe(true);
    expect(isValidWorkingHoursRange("00:00-23:59")).toBe(true);
  });

  it("ignores surrounding whitespace", () => {
    expect(isValidWorkingHoursRange(" 09:00-18:00 ")).toBe(true);
  });

  for (const invalid of [
    "9:00-18:00", // not zero padded
    "09:00-18:0", // short
    "24:00-18:00", // no 24th hour
    "09:60-18:00", // no 60th minute
    "09:00 تا 18:00", // not the wire format
    "09:00",
    "",
  ]) {
    it(`rejects ${JSON.stringify(invalid)}`, () => {
      expect(isValidWorkingHoursRange(invalid)).toBe(false);
    });
  }
});

describe("workingHoursToForm", () => {
  it("maps stored days to form values", () => {
    expect(
      workingHoursToForm({ sat: "09:00-18:00", mon: "18:00-02:00" })
    ).toEqual({ sat: "09:00-18:00", mon: "18:00-02:00" });
  });

  it("returns an empty object for an absent record", () => {
    expect(workingHoursToForm(undefined)).toEqual({});
    expect(workingHoursToForm(null)).toEqual({});
    expect(workingHoursToForm({})).toEqual({});
  });

  it("drops ranges the DTO would reject", () => {
    expect(
      workingHoursToForm({
        sat: "9-18",
        sun: "25:00-10:00",
        mon: "hello",
        tue: "09:00-18:00",
      })
    ).toEqual({ tue: "09:00-18:00" });
  });

  it("drops unknown day keys and blank values", () => {
    expect(
      workingHoursToForm({ xyz: "09:00-18:00", sat: "", sun: "10:00-22:00" })
    ).toEqual({ sun: "10:00-22:00" });
  });

  it("trims the kept range", () => {
    expect(workingHoursToForm({ sat: " 09:00-18:00 " })).toEqual({
      sat: "09:00-18:00",
    });
  });
});

describe("methodsToForm", () => {
  it("keeps only known values, in their stored order", () => {
    expect(
      methodsToForm(["delivery", "telepathy", "qr"], orderingMethodValues)
    ).toEqual(["delivery", "qr"]);
    expect(methodsToForm(["wallet", "cash"], paymentMethodValues)).toEqual([
      "wallet",
      "cash",
    ]);
  });

  it("returns undefined for an absent list", () => {
    expect(methodsToForm(undefined, orderingMethodValues)).toBeUndefined();
    expect(methodsToForm(null, orderingMethodValues)).toBeUndefined();
  });

  it("returns undefined when nothing known survives, so a save does not clear it", () => {
    expect(methodsToForm(["telepathy"], orderingMethodValues)).toBeUndefined();
    expect(methodsToForm([], orderingMethodValues)).toBeUndefined();
  });
});
