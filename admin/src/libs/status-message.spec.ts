import { describe, expect, it } from "vitest";
import { statusMessage } from "./status-message";

describe("statusMessage", () => {
  it("returns the backend message for 403 when the backend spoke", () => {
    const err = {
      response: { status: 403, data: { message: "دسترسی ندارید" } },
    };
    expect(statusMessage(err)).toBe("دسترسی ندارید");
  });

  it("falls back to a Persian 403 message without a backend message", () => {
    expect(statusMessage({ response: { status: 403 } })).toBe(
      "دسترسی به این بخش ندارید.",
    );
  });

  it("falls back to a Persian 404 message without a backend message", () => {
    expect(statusMessage({ response: { status: 404 } })).toBe("مورد یافت نشد.");
  });

  it("falls back to a Persian 429 message without a backend message", () => {
    expect(statusMessage({ response: { status: 429 } })).toBe(
      "درخواست‌ها بیش از حد مجاز است. کمی صبر کنید.",
    );
  });

  it("returns the backend message for other statuses", () => {
    const err = {
      response: { status: 500, data: { message: "خطای سرور" } },
    };
    expect(statusMessage(err)).toBe("خطای سرور");
  });

  it("falls back to the axios message without a response", () => {
    expect(statusMessage({ message: "Network Error" })).toBe("Network Error");
  });

  it("falls back to the generic message for an empty error", () => {
    expect(statusMessage(null)).toBe("خطای ناشناخته");
  });
});
