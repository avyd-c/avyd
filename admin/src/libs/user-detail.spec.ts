import { describe, expect, it } from "vitest";
import type { ApiEnvelope } from "./api";
import {
  type AdminUserDetail,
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
});
