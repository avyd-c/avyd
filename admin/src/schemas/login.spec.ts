import { describe, expect, it } from "vitest";
import { loginSchema } from "./login";

describe("loginSchema", () => {
  const password = "secret";

  it("accepts a Latin-digit phone number", () => {
    const res = loginSchema.safeParse({
      phonenumber: "09123456789",
      password,
    });
    expect(res.success).toBe(true);
  });

  it("accepts Persian digits and normalizes them to Latin", () => {
    const res = loginSchema.safeParse({
      phonenumber: "۰۹۱۲۳۴۵۶۷۸۹",
      password,
    });
    expect(res.success).toBe(true);
    if (res.success) expect(res.data.phonenumber).toBe("09123456789");
  });

  it("accepts Arabic-Indic digits and normalizes them to Latin", () => {
    const res = loginSchema.safeParse({
      phonenumber: "٠٩١٢٣٤٥٦٧٨٩",
      password,
    });
    expect(res.success).toBe(true);
    if (res.success) expect(res.data.phonenumber).toBe("09123456789");
  });

  it("trims surrounding whitespace", () => {
    const res = loginSchema.safeParse({
      phonenumber: " 09123456789 ",
      password,
    });
    expect(res.success).toBe(true);
    if (res.success) expect(res.data.phonenumber).toBe("09123456789");
  });

  it.each(["0912345678", "08123456789", "091234567890", "abc"])(
    "rejects invalid phone %s",
    (phonenumber) => {
      expect(loginSchema.safeParse({ phonenumber, password }).success).toBe(
        false,
      );
    },
  );

  it("rejects an empty password", () => {
    expect(
      loginSchema.safeParse({ phonenumber: "09123456789", password: "" })
        .success,
    ).toBe(false);
  });
});
