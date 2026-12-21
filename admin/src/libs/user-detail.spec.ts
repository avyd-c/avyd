import { describe, expect, it } from "vitest";
import type { ApiEnvelope } from "./api";
import {
  type AdminUserDetail,
  buildUserUpdateBody,
  joinWorkingHours,
  sanitizeWorkingHours,
  splitWorkingHours,
  userDetailFromEnvelope,
  valuesFromUser,
} from "./user-detail";

const user: AdminUserDetail = {
  _id: "6f0c9d1e-1f3a-4b7c-9d2e-3a4b5c6d7e8f",
  name: "کافه رُز",
  businessName: "کافه رُز",
  businessType: "cafe",
  phonenumber: "09111111111",
  ordering_methods: ["qr", "delivery"],
  payment_methods: ["card"],
  established_date: "2020-03-01T12:00:00.000Z",
  business_license_number: "14012345678",
  tax_id: "0012345678",
  role: "admin",
  isActive: false,
  currentPlan: "0b8f7a2c-1d2e-4f3a-8b9c-0d1e2f3a4b5c",
};

function envelope(
  data: { user: AdminUserDetail },
): ApiEnvelope<{ user: AdminUserDetail }> {
  return { success: true, data, message: "ok", statusCode: 200 };
}

describe("userDetailFromEnvelope", () => {
  it("unwraps the { user } envelope once and returns the inner user", () => {
    const result = userDetailFromEnvelope(envelope({ user }));

    expect(result).toBe(user);
    expect(result.name).toBe("کافه رُز");
    expect(result).not.toHaveProperty("user");
  });
});

describe("valuesFromUser", () => {
  it("keeps the server role and isActive instead of the form defaults", () => {
    const values = valuesFromUser(user);

    expect(values.role).toBe("admin");
    expect(values.isActive).toBe(false);
  });

  it("carries the five business-profile fields through to the form", () => {
    const values = valuesFromUser(user);

    expect(values.ordering_methods).toEqual(["qr", "delivery"]);
    expect(values.payment_methods).toEqual(["card"]);
    expect(values.established_date).toBe("2020-03-01T12:00:00.000Z");
    expect(values.business_license_number).toBe("14012345678");
    expect(values.tax_id).toBe("0012345678");
  });

  it("drops a legacy workingHours value before it reaches the form", () => {
    const values = valuesFromUser({
      ...user,
      workingHours: { sat: "09:00-18:00", mon: "9-18", xyz: "10:00-11:00" },
    });

    expect(values.workingHours).toEqual({ sat: "09:00-18:00" });
  });
});

describe("buildUserUpdateBody", () => {
  const values = valuesFromUser(user);

  it("omits role and isActive when they still match the loaded user", () => {
    const body = buildUserUpdateBody(user, values);

    expect(body).not.toHaveProperty("role");
    expect(body).not.toHaveProperty("isActive");
  });

  it("returns no admin-controlled fields when nothing changed", () => {
    const original: AdminUserDetail = { _id: "u", role: "user", isActive: true };
    const body = buildUserUpdateBody(original, valuesFromUser(original));

    expect(body).not.toHaveProperty("role");
    expect(body).not.toHaveProperty("isActive");
  });

  it("keeps other edits in the body", () => {
    const body = buildUserUpdateBody(user, {
      ...values,
      phonenumber: "09222222222",
    });

    expect(body.phonenumber).toBe("09222222222");
    expect(body.name).toBe("کافه رُز");
  });

  it("includes role only when it changed", () => {
    const body = buildUserUpdateBody(user, { ...values, role: "user" });

    expect(body.role).toBe("user");
    expect(body).not.toHaveProperty("isActive");
  });

  it("includes isActive only when it changed", () => {
    const body = buildUserUpdateBody(user, { ...values, isActive: true });

    expect(body.isActive).toBe(true);
    expect(typeof body.isActive).toBe("boolean");
    expect(body).not.toHaveProperty("role");
  });

  it("sends isActive: false as a boolean when an active user is deactivated", () => {
    const body = buildUserUpdateBody(
      { ...user, isActive: true },
      { ...values, isActive: false },
    );

    expect(body.isActive).toBe(false);
    expect(typeof body.isActive).toBe("boolean");
  });

  it("sends isActive: true when reactivating from the fresh server original", () => {
    // After a deactivation save the original must be the inactive row, so
    // re-checking «فعال» is a real change and reaches the backend (#497).
    const fresh: AdminUserDetail = { ...user, isActive: false };
    const body = buildUserUpdateBody(fresh, {
      ...valuesFromUser(fresh),
      isActive: true,
    });

    expect(body.isActive).toBe(true);
    expect(typeof body.isActive).toBe("boolean");
  });

  it("drops a reactivation while the original is still the pre-save row", () => {
    // The pre-save original still says active: the re-check looks unchanged
    // and is silently omitted, which is the bug fixed by re-baselining the
    // form after every save (#497).
    const stale: AdminUserDetail = { ...user, isActive: true };
    const body = buildUserUpdateBody(stale, {
      ...valuesFromUser(stale),
      isActive: true,
    });

    expect(body).not.toHaveProperty("isActive");
  });

  it("does not resend role on a name-only save once the original is fresh", () => {
    // The role change was already saved; the fresh original carries it, so an
    // unrelated edit must not revoke that user's sessions again (#497).
    const fresh: AdminUserDetail = { ...user, role: "admin" };
    const body = buildUserUpdateBody(fresh, {
      ...valuesFromUser(fresh),
      name: "کافه رُز جدید",
    });

    expect(body.name).toBe("کافه رُز جدید");
    expect(body).not.toHaveProperty("role");
    expect(body).not.toHaveProperty("isActive");
  });

  it("resends role while the original is still the pre-save row", () => {
    const stale: AdminUserDetail = { ...user, role: "user" };
    const body = buildUserUpdateBody(stale, {
      ...valuesFromUser(stale),
      role: "admin",
      name: "کافه رُز جدید",
    });

    expect(body.role).toBe("admin");
  });

  it("treats a missing role/isActive on the loaded user as the form defaults", () => {
    const body = buildUserUpdateBody(
      { _id: user._id },
      { ...values, role: "user", isActive: true },
    );

    expect(body).not.toHaveProperty("role");
    expect(body).not.toHaveProperty("isActive");
  });

  it("does not mutate the form values", () => {
    const input = { ...values, role: "user" as const };
    buildUserUpdateBody(user, input);

    expect(input.role).toBe("user");
  });
});

describe("sanitizeWorkingHours", () => {
  it("keeps well-formed ranges on working days", () => {
    expect(
      sanitizeWorkingHours({ sat: "09:00-18:00", mon: "18:00-02:00" }),
    ).toEqual({ sat: "09:00-18:00", mon: "18:00-02:00" });
  });

  it("drops values the strict backend DTO would reject", () => {
    expect(
      sanitizeWorkingHours({ mon: "9-18", tue: "09:00-25:00", wed: "" }),
    ).toBeUndefined();
  });

  it("drops day keys outside the seven working days", () => {
    expect(
      sanitizeWorkingHours({ xyz: "09:00-18:00", fri: "10:00-12:00" }),
    ).toEqual({ fri: "10:00-12:00" });
  });

  it("returns undefined when there is nothing to send", () => {
    expect(sanitizeWorkingHours(undefined)).toBeUndefined();
    expect(sanitizeWorkingHours({})).toBeUndefined();
  });
});

describe("splitWorkingHours / joinWorkingHours", () => {
  it("splits a valid range for the two time inputs", () => {
    expect(splitWorkingHours("09:00-18:00")).toEqual({
      start: "09:00",
      end: "18:00",
    });
  });

  it("shows empty inputs for a legacy value instead of invalid times", () => {
    expect(splitWorkingHours("9-18")).toEqual({ start: "", end: "" });
    expect(splitWorkingHours(undefined)).toEqual({ start: "", end: "" });
  });

  it("joins only a complete range and treats a half-filled day as closed", () => {
    expect(joinWorkingHours("09:00", "18:00")).toBe("09:00-18:00");
    expect(joinWorkingHours("09:00", "")).toBeUndefined();
    expect(joinWorkingHours("", "18:00")).toBeUndefined();
  });
});
