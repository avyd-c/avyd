import { describe, expect, it } from "vitest";
import { stationSchema } from "./schemas";

const valid = { name: "گریل", isActive: true, sortOrder: 1 };

describe("stationSchema", () => {
  it("accepts a filled station", () => {
    expect(stationSchema.parse(valid)).toEqual({
      name: "گریل",
      isActive: true,
      sortOrder: 1,
    });
  });

  it("trims the name on the parsed value", () => {
    expect(stationSchema.parse({ ...valid, name: "  گریل  " }).name).toBe("گریل");
  });

  it("rejects a blank or over-long name", () => {
    expect(stationSchema.safeParse({ ...valid, name: "   " }).success).toBe(false);
    expect(
      stationSchema.safeParse({ ...valid, name: "x".repeat(61) }).success
    ).toBe(false);
  });

  it("coerces the numeric input's string form", () => {
    // NumericField parses typed digits (Persian included) into a number with
    // `parseNumericInput`; a string only appears when the browser hands one
    // back, and zod still normalises it.
    expect(stationSchema.parse({ ...valid, sortOrder: "12" as never }).sortOrder).toBe(12);
  });

  it("rejects a negative, fractional or out-of-range sort order", () => {
    expect(stationSchema.safeParse({ ...valid, sortOrder: -1 }).success).toBe(false);
    expect(stationSchema.safeParse({ ...valid, sortOrder: 1.5 }).success).toBe(false);
    expect(stationSchema.safeParse({ ...valid, sortOrder: 10_001 }).success).toBe(false);
  });
});
