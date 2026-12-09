import { describe, it, expect } from "vitest";
import { extractCashRegisterItems } from "./items";

/**
 * List-tolerance pins: the unlinked-employee `{ items: [] }`, a missing
 * `items` key and a bare array must all collapse to `[]` — never a crash in
 * the register picker.
 */

describe("extractCashRegisterItems", () => {
  it("reads the enveloped items array", () => {
    expect(
      extractCashRegisterItems({ data: { items: [{ _id: "r1" }] } })
    ).toEqual([{ _id: "r1" }]);
  });

  it("collapses the unlinked-employee [] and missing keys to []", () => {
    expect(extractCashRegisterItems({ data: { items: [] } })).toEqual([]);
    expect(extractCashRegisterItems({ data: {} })).toEqual([]);
    expect(extractCashRegisterItems({ data: null })).toEqual([]);
    expect(extractCashRegisterItems(null)).toEqual([]);
    expect(extractCashRegisterItems(undefined)).toEqual([]);
  });

  it("accepts a bare array payload", () => {
    expect(extractCashRegisterItems([{ _id: "r1" }])).toEqual([{ _id: "r1" }]);
  });
});
