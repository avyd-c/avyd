import { describe, expect, it } from "vitest";
import { editUserSchema } from "./user";

describe("editUserSchema", () => {
  const base = { name: "Alice", phonenumber: "09123456789" };

  it("accepts a past subscription start date", () => {
    const past = new Date(Date.now() - 86400000 * 30).toISOString();
    const res = editUserSchema.safeParse({ ...base, subscriptionStartDate: past });
    expect(res.success).toBe(true);
  });

  it("treats an empty email as absent", () => {
    const res = editUserSchema.safeParse({ ...base, email: "" });
    expect(res.success).toBe(true);
    if (res.success) expect(res.data.email).toBeUndefined();
  });

  it("treats an empty seating capacity as absent", () => {
    const res = editUserSchema.safeParse({ ...base, seatingCapacity: "" });
    expect(res.success).toBe(true);
    if (res.success) expect(res.data.seatingCapacity).toBeUndefined();
  });

  it("accepts Persian-digit phone numbers and normalizes them to Latin", () => {
    const res = editUserSchema.safeParse({ ...base, phonenumber: "۰۹۱۲۳۴۵۶۷۸۹" });
    expect(res.success).toBe(true);
    if (res.success) expect(res.data.phonenumber).toBe("09123456789");
  });

  it("trims the deactivation reason and caps it at 500 characters", () => {
    const res = editUserSchema.safeParse({
      ...base,
      reason: `  ${"x".repeat(500)}  `,
    });
    expect(res.success).toBe(true);
    if (res.success) expect(res.data.reason).toBe("x".repeat(500));
  });

  it("rejects a deactivation reason longer than 500 characters", () => {
    const res = editUserSchema.safeParse({ ...base, reason: "x".repeat(501) });
    expect(res.success).toBe(false);
  });

  it("accepts per-day working hours in HH:MM-HH:MM with every day optional", () => {
    const res = editUserSchema.safeParse({
      ...base,
      workingHours: { sat: "09:00-18:00", mon: "18:00-02:00" },
    });
    expect(res.success).toBe(true);
  });

  it("rejects a working hours value that is not HH:MM-HH:MM", () => {
    const res = editUserSchema.safeParse({
      ...base,
      workingHours: { mon: "9-18" },
    });
    expect(res.success).toBe(false);
  });
});
