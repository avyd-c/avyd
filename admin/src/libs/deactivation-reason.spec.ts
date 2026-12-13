import { describe, expect, it } from "vitest";
import {
  DEACTIVATION_REASON_MAX_LENGTH,
  DEACTIVATION_REASON_REQUIRED_MESSAGE,
  DEACTIVATION_REASON_TOO_LONG_MESSAGE,
  canConfirmDeactivation,
  deactivationReasonError,
  normalizeDeactivationReason,
  reasonForActiveChange,
} from "./deactivation-reason";

describe("normalizeDeactivationReason", () => {
  it("trims surrounding whitespace", () => {
    expect(normalizeDeactivationReason("  حساب بدهکار است  ")).toBe(
      "حساب بدهکار است",
    );
  });

  it("treats null and undefined as empty", () => {
    expect(normalizeDeactivationReason(null)).toBe("");
    expect(normalizeDeactivationReason(undefined)).toBe("");
  });
});

describe("deactivationReasonError", () => {
  it("requires a reason when the value is empty or whitespace only", () => {
    expect(deactivationReasonError("")).toBe(
      DEACTIVATION_REASON_REQUIRED_MESSAGE,
    );
    expect(deactivationReasonError("   ")).toBe(
      DEACTIVATION_REASON_REQUIRED_MESSAGE,
    );
    expect(deactivationReasonError(undefined)).toBe(
      DEACTIVATION_REASON_REQUIRED_MESSAGE,
    );
  });

  it("accepts exactly 500 characters after trim", () => {
    expect(deactivationReasonError(`${"x".repeat(500)}   `)).toBeNull();
  });

  it("rejects more than 500 characters after trim", () => {
    expect(deactivationReasonError("x".repeat(501))).toBe(
      DEACTIVATION_REASON_TOO_LONG_MESSAGE,
    );
  });

  it("counts the trimmed length, not the raw length", () => {
    const padded = `  ${"x".repeat(DEACTIVATION_REASON_MAX_LENGTH)}  `;
    expect(padded.length).toBeGreaterThan(DEACTIVATION_REASON_MAX_LENGTH);
    expect(deactivationReasonError(padded)).toBeNull();
  });
});

describe("canConfirmDeactivation", () => {
  it("blocks an empty or too-long reason", () => {
    expect(canConfirmDeactivation("")).toBe(false);
    expect(canConfirmDeactivation("x".repeat(501))).toBe(false);
  });

  it("blocks while the request is in flight", () => {
    expect(canConfirmDeactivation("دلیل معتبر", true)).toBe(false);
  });

  it("allows a valid reason when idle", () => {
    expect(canConfirmDeactivation("دلیل معتبر")).toBe(true);
  });
});

describe("reasonForActiveChange", () => {
  it("returns the trimmed reason for active -> inactive", () => {
    expect(reasonForActiveChange(true, false, "  تخلف مالی  ")).toBe(
      "تخلف مالی",
    );
  });

  it("omits the reason when the user stays active", () => {
    expect(reasonForActiveChange(true, true, "تخلف مالی")).toBeUndefined();
  });

  it("omits the reason when reactivating", () => {
    expect(reasonForActiveChange(false, true, "تخلف مالی")).toBeUndefined();
  });

  it("omits the reason for an already-inactive user", () => {
    expect(reasonForActiveChange(false, false, "تخلف مالی")).toBeUndefined();
  });

  it("omits an empty reason", () => {
    expect(reasonForActiveChange(true, false, "   ")).toBeUndefined();
    expect(reasonForActiveChange(true, false, undefined)).toBeUndefined();
  });
});
