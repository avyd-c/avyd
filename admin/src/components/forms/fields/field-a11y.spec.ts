import { describe, expect, it } from "vitest";
import { describedBy, fieldAria, fieldErrorId } from "./field-a11y";

describe("fieldErrorId", () => {
  it("derives a stable id from the control id", () => {
    expect(fieldErrorId("coupon-code")).toBe("coupon-code-error");
    expect(fieldErrorId("coupon-code")).toBe(fieldErrorId("coupon-code"));
  });

  it("keeps distinct controls on distinct error ids", () => {
    expect(fieldErrorId("start-date")).not.toBe(fieldErrorId("end-date"));
  });
});

describe("describedBy", () => {
  it("returns undefined when nothing is described", () => {
    expect(describedBy()).toBeUndefined();
    expect(describedBy(undefined, false, null)).toBeUndefined();
  });

  it("joins every present id in order", () => {
    expect(describedBy("a-error", "a-hint")).toBe("a-error a-hint");
  });

  it("drops absent ids without leaving gaps", () => {
    expect(describedBy(undefined, "a-hint")).toBe("a-hint");
    expect(describedBy("a-error", false)).toBe("a-error");
  });
});

describe("fieldAria", () => {
  it("marks nothing when there is no error and no hint", () => {
    expect(fieldAria({ controlId: "name", hasError: false })).toEqual({
      "aria-invalid": undefined,
      "aria-describedby": undefined,
    });
  });

  it("marks the control invalid and points at its error id", () => {
    expect(fieldAria({ controlId: "name", hasError: true })).toEqual({
      "aria-invalid": true,
      "aria-describedby": "name-error",
    });
  });

  it("announces the error before the hint", () => {
    expect(
      fieldAria({ controlId: "name", hasError: true, hintId: "name-hint" }),
    ).toEqual({
      "aria-invalid": true,
      "aria-describedby": "name-error name-hint",
    });
  });

  it("keeps a hint described without marking the control invalid", () => {
    expect(
      fieldAria({ controlId: "name", hasError: false, hintId: "name-hint" }),
    ).toEqual({
      "aria-invalid": undefined,
      "aria-describedby": "name-hint",
    });
  });
});
