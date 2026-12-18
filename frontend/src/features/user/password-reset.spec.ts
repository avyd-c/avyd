import { describe, expect, it } from "vitest";
import { forgotPasswordFieldName, forgotPasswordSubmit } from "./password-reset";

const PHONE = "09123456789";
const OTP = "123456";
const NEW_PASSWORD = "newpass1";

describe("forgotPasswordSubmit (#367)", () => {
  it("builds the wire body from the visible fields", () => {
    expect(forgotPasswordSubmit(PHONE, OTP, NEW_PASSWORD)).toEqual({
      ready: true,
      body: { phonenumber: PHONE, otp: OTP, password: NEW_PASSWORD },
    });
  });

  it("blocks an incomplete OTP instead of dispatching the request", () => {
    for (const otp of ["", "12345", "1234567", "12345a"]) {
      expect(forgotPasswordSubmit(PHONE, otp, NEW_PASSWORD)).toEqual({
        ready: false,
        message: "کد ۶ رقمی را وارد کنید",
      });
    }
  });

  it("surfaces the schema message for a short new password", () => {
    expect(forgotPasswordSubmit(PHONE, OTP, "123")).toEqual({
      ready: false,
      message: "رمز عبور جدید باید حداقل ۸ کاراکتر باشد",
    });
  });

  it("checks the OTP before the password", () => {
    expect(forgotPasswordSubmit(PHONE, "", "")).toEqual({
      ready: false,
      message: "کد ۶ رقمی را وارد کنید",
    });
  });
});

describe("forgotPasswordFieldName (#367)", () => {
  it("maps the DTO name password onto the rendered newPassword field", () => {
    expect(forgotPasswordFieldName("password")).toBe("newPassword");
  });

  it("passes every other field name through untouched", () => {
    for (const name of ["newPassword", "otp", "phonenumber", "root"]) {
      expect(forgotPasswordFieldName(name)).toBe(name);
    }
  });
});
