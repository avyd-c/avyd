import { describe, expect, it } from "vitest";
import {
  customerInitial,
  customerTelHref,
  customerWhatsappHref,
  marketingOptOutLabel,
  ordersCountLabel,
} from "./display";

describe("customerInitial", () => {
  it("uses the first letter of the name, then the phone", () => {
    expect(customerInitial("علی رضایی", "0912")).toBe("ع");
    expect(customerInitial("", "09123456789")).toBe("0");
    expect(customerInitial("  سارا ", "0912")).toBe("س");
  });

  it("falls back to «؟» when neither exists", () => {
    expect(customerInitial("", "")).toBe("؟");
    expect(customerInitial("   ", "")).toBe("؟");
  });
});

describe("customerTelHref", () => {
  it("builds a tel link from the stored digits", () => {
    expect(customerTelHref("09123456789")).toBe("tel:09123456789");
    expect(customerTelHref("+98 912 345 6789")).toBe("tel:+989123456789");
  });

  it("returns null when there is nothing to dial", () => {
    expect(customerTelHref("")).toBeNull();
    expect(customerTelHref(" — ")).toBeNull();
  });
});

describe("customerWhatsappHref", () => {
  it("converts a domestic 09 number to international form", () => {
    expect(customerWhatsappHref("09123456789")).toBe(
      "https://wa.me/989123456789",
    );
  });

  it("keeps an already-international number's digits", () => {
    expect(customerWhatsappHref("989123456789")).toBe(
      "https://wa.me/989123456789",
    );
    expect(customerWhatsappHref("+1 555 0100")).toBe("https://wa.me/15550100");
  });

  it("returns null for an empty phone", () => {
    expect(customerWhatsappHref("")).toBeNull();
  });
});

describe("marketingOptOutLabel", () => {
  it("states a recorded opt-out plainly", () => {
    expect(marketingOptOutLabel(true)).toBe(
      "عدم دریافت پیام‌های تبلیغاتی: ثبت شده",
    );
  });

  it("never reads a missing opt-out as consent", () => {
    expect(marketingOptOutLabel(false)).toBe(
      "عدم دریافت پیام‌های تبلیغاتی: ثبت نشده (به معنی رضایت نیست)",
    );
  });
});

describe("ordersCountLabel", () => {
  it("renders Persian digits, and a plain caption for zero", () => {
    expect(ordersCountLabel(3)).toContain("۳");
    expect(ordersCountLabel(0)).toBe("بدون سفارش");
  });
});
