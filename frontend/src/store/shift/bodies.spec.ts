import { describe, it, expect } from "vitest";
import {
  buildClockInBody,
  hasAssignableRegisters,
  selectOwnShifts,
} from "./bodies";

/**
 * Clock-contract pins: the client never sends `employeeId`, blank cash is
 * omitted (optional `Min(0)`), and «شیفت من» history is the forced-self list
 * for employees vs. owner self-opens (`employeeId` null) for owners.
 */

describe("buildClockInBody", () => {
  it("builds the exact body with no employeeId", () => {
    const res = buildClockInBody({
      cashRegisterId: "reg-1",
      openingCash: 50000,
    });
    expect(res.error).toBeUndefined();
    expect(res.body).toEqual({ cashRegisterId: "reg-1", openingCash: 50000 });
    expect(res.body).not.toHaveProperty("employeeId");
  });

  it("omits a blank openingCash instead of sending zero/empty", () => {
    expect(
      buildClockInBody({ cashRegisterId: "reg-1", openingCash: "" }).body
    ).toEqual({ cashRegisterId: "reg-1" });
    expect(
      buildClockInBody({ cashRegisterId: "reg-1" }).body
    ).toEqual({ cashRegisterId: "reg-1" });
  });

  it("rejects a missing register and a negative opening", () => {
    expect(buildClockInBody({ cashRegisterId: "  " }).error).toBe(
      "صندوق را انتخاب کن."
    );
    expect(
      buildClockInBody({ cashRegisterId: "reg-1", openingCash: -10 }).error
    ).toBe("مبلغ اولیه نامعتبر است.");
    expect(
      buildClockInBody({ cashRegisterId: "reg-1", openingCash: "abc" }).error
    ).toBe("مبلغ اولیه نامعتبر است.");
  });
});

describe("selectOwnShifts", () => {
  const rows = [
    { _id: "self", employeeId: null },
    { _id: "staff", employeeId: "emp-1" },
    { _id: "legacy" },
  ];

  it("returns employee rows verbatim (backend already forced-self)", () => {
    expect(selectOwnShifts(rows, "employee")).toEqual(rows);
  });

  it("keeps only owner self-opens for user/admin", () => {
    expect(selectOwnShifts(rows, "user").map((r) => r._id)).toEqual([
      "self",
      "legacy",
    ]);
    expect(selectOwnShifts(rows, "admin").map((r) => r._id)).toEqual([
      "self",
      "legacy",
    ]);
  });

  it("returns [] for a non-array payload", () => {
    expect(selectOwnShifts(null as never, "user")).toEqual([]);
  });

  it("keeps every row when the role comes from the employee wire payload", () => {
    // /auth/me and /auth/employee-login now carry role: "employee" (issue #25).
    const employee = { role: "employee" } as const;
    expect(selectOwnShifts(rows, employee.role)).toEqual(rows);
  });
});

describe("hasAssignableRegisters", () => {
  it("is false for the unlinked-employee [] (and nullish)", () => {
    expect(hasAssignableRegisters([])).toBe(false);
    expect(hasAssignableRegisters(null)).toBe(false);
    expect(hasAssignableRegisters(undefined)).toBe(false);
  });

  it("is true when at least one register is linked", () => {
    expect(hasAssignableRegisters([{ _id: "r1" }])).toBe(true);
  });
});
