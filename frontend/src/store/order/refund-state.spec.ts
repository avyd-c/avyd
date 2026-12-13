import { describe, expect, it } from "vitest";
import { refundAmountError } from "./refund-state";

/**
 * #198 — the refund dialog's amount rules. The cap is the server's own
 * `refundable` balance; the exact cap is valid (the whole remaining balance
 * can be refunded), one rial more is not.
 */
const REFUNDABLE = 150_000;

describe("refundAmountError", () => {
  it("rejects an empty or blank amount", () => {
    expect(refundAmountError("", REFUNDABLE)).not.toBeNull();
    expect(refundAmountError("   ", REFUNDABLE)).not.toBeNull();
  });

  it("rejects zero", () => {
    expect(refundAmountError("0", REFUNDABLE)).not.toBeNull();
  });

  it("rejects a negative amount", () => {
    expect(refundAmountError("-1000", REFUNDABLE)).not.toBeNull();
  });

  it("rejects a non-integer or non-numeric amount", () => {
    expect(refundAmountError("10.5", REFUNDABLE)).not.toBeNull();
    expect(refundAmountError("abc", REFUNDABLE)).not.toBeNull();
  });

  it("rejects one rial over the refundable cap", () => {
    expect(refundAmountError(String(REFUNDABLE + 1), REFUNDABLE)).not.toBeNull();
  });

  it("accepts the exact cap", () => {
    expect(refundAmountError(String(REFUNDABLE), REFUNDABLE)).toBeNull();
  });

  it("accepts a valid partial amount", () => {
    expect(refundAmountError("25000", REFUNDABLE)).toBeNull();
  });

  it("rejects any amount when nothing is refundable", () => {
    expect(refundAmountError("1000", 0)).not.toBeNull();
  });
});
