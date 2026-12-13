import { describe, it, expect } from "vitest";
import {
  createEmployeeSchema,
  updateEmployeeSchema,
} from "./schemas";

const registerId = "4c1f0f7e-2b3a-4c5d-9e8f-0123456789ab";

/**
 * These bounds mirror `backend/src/employee/dto/create-employee.dto.ts`. The
 * uppercase username case is the one that used to pass here and be rejected
 * by the server with a 400.
 */
describe("createEmployeeSchema", () => {
  const valid = {
    name: "علی",
    username: "ali",
    password: "123456",
    position: "",
    cashRegisterIds: [registerId],
  };

  it("accepts a lowercase username, a six-character password and UUID registers", () => {
    expect(createEmployeeSchema.safeParse(valid).success).toBe(true);
  });

  it("rejects an uppercase username the server would reject", () => {
    expect(
      createEmployeeSchema.safeParse({ ...valid, username: "Ali" }).success,
    ).toBe(false);
  });

  it("rejects a password shorter than six characters", () => {
    expect(
      createEmployeeSchema.safeParse({ ...valid, password: "12345" }).success,
    ).toBe(false);
  });

  it("rejects an empty name and a non-UUID register id", () => {
    expect(
      createEmployeeSchema.safeParse({ ...valid, name: "" }).success,
    ).toBe(false);
    expect(
      createEmployeeSchema.safeParse({ ...valid, cashRegisterIds: ["r1"] })
        .success,
    ).toBe(false);
  });

  it("defaults permissions to none and accepts the capability vocabulary", () => {
    const parsed = createEmployeeSchema.parse(valid);
    expect(parsed.permissions).toEqual([]);
    expect(
      createEmployeeSchema.safeParse({
        ...valid,
        permissions: ["orders:read", "shifts:write"],
      }).success,
    ).toBe(true);
  });

  it("rejects a permission the backend vocabulary does not define", () => {
    expect(
      createEmployeeSchema.safeParse({
        ...valid,
        permissions: ["orders:delete"],
      }).success,
    ).toBe(false);
  });
});

describe("updateEmployeeSchema", () => {
  it("treats a blank password as keep-the-current-one", () => {
    expect(
      updateEmployeeSchema.safeParse({ id: registerId, password: "" }).success,
    ).toBe(true);
  });

  it("still enforces the six-character floor on a non-empty password", () => {
    expect(
      updateEmployeeSchema.safeParse({ id: registerId, password: "12345" })
        .success,
    ).toBe(false);
    expect(
      updateEmployeeSchema.safeParse({ id: registerId, password: "123456" })
        .success,
    ).toBe(true);
  });

  it("carries the saved grant through and rejects an unknown code", () => {
    const parsed = updateEmployeeSchema.parse({
      id: registerId,
      permissions: ["inventory:read"],
    });
    expect(parsed.permissions).toEqual(["inventory:read"]);
    expect(
      updateEmployeeSchema.safeParse({
        id: registerId,
        permissions: ["inventory:delete"],
      }).success,
    ).toBe(false);
  });

  it("leaves an omitted grant undefined so the server keeps the stored codes", () => {
    expect(updateEmployeeSchema.parse({ id: registerId }).permissions).toBeUndefined();
  });
});
