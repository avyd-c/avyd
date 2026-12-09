import { describe, expect, it } from "vitest";
import { phoneSchema } from "./login-schema";

describe("login phoneSchema", () => {
  it.each([
    ["09123456789", "09123456789"],
    ["+989123456789", "09123456789"],
    ["+98 912 345 6789", "09123456789"],
    ["00989123456789", "09123456789"],
    ["989123456789", "09123456789"],
    ["9123456789", "09123456789"],
    ["۰۹۱۲۳۴۵۶۷۸۹", "09123456789"],
  ])("accepts %s and hands on the canonical 09 form", (input, canonical) => {
    const result = phoneSchema.safeParse({ phone: input });

    expect(result.success).toBe(true);
    if (result.success) expect(result.data.phone).toBe(canonical);
  });

  it.each(["", "+98912", "0912345678", "abc", "+9891234567890"])(
    "rejects %s with the field message",
    (input) => {
      const result = phoneSchema.safeParse({ phone: input });

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0].path).toEqual(["phone"]);
        expect(result.error.issues[0].message).toContain("شماره تلفن معتبر نیست");
      }
    }
  );
});
