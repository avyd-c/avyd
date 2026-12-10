import { describe, it, expect } from "vitest";
import { isEmployeeRole } from "./role";

/**
 * The employee `role` discriminator now travels on the wire (issue #25).
 * These pins lock the one place that decides "is this session staff?" so the
 * POS, shift and stock-proposal branches cannot silently flip an employee
 * back into the owner flow.
 */
describe("isEmployeeRole", () => {
  it("recognises the exact lowercase employee wire role", () => {
    expect(isEmployeeRole("employee")).toBe(true);
  });

  it("rejects owner roles and a missing/legacy role", () => {
    expect(isEmployeeRole("user")).toBe(false);
    expect(isEmployeeRole("admin")).toBe(false);
    expect(isEmployeeRole(undefined)).toBe(false);
    expect(isEmployeeRole(null)).toBe(false);
    expect(isEmployeeRole("")).toBe(false);
  });
});
