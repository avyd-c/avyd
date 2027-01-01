import { describe, expect, it } from "vitest";
import {
  COMPLAINTS_SEARCH_STORAGE_KEY,
  CUSTOMER_DETAIL_ERROR_FALLBACK,
  CUSTOMER_TABS,
  buildCustomerNotesPayload,
  classifyCustomerDetailResult,
  customerDetailErrorMessage,
  customerTabLink,
  customerTabLabel,
  toCustomerTab,
} from "./detail";

describe("toCustomerTab", () => {
  it("keeps every known tab", () => {
    for (const tab of CUSTOMER_TABS) {
      expect(toCustomerTab(tab)).toBe(tab);
    }
  });

  it("falls back to the first tab for absent or hand-edited values", () => {
    expect(toCustomerTab(null)).toBe("orders");
    expect(toCustomerTab(undefined)).toBe("orders");
    expect(toCustomerTab("")).toBe("orders");
    expect(toCustomerTab("hacked")).toBe("orders");
  });

  it("labels each tab in Persian", () => {
    expect(CUSTOMER_TABS.map(customerTabLabel)).toEqual([
      "سفارش‌ها",
      "بدهی‌ها",
      "امتیازها",
      "یادداشت",
      "شکایت‌ها",
    ]);
  });
});

describe("classifyCustomerDetailResult", () => {
  it("is ready only for a settled success", () => {
    expect(classifyCustomerDetailResult({ ok: true })).toBe("ready");
  });

  it("maps a real 404 envelope to not-found", () => {
    expect(
      classifyCustomerDetailResult({
        ok: false,
        error: { statusCode: 404, message: "مشتری پیدا نشد" },
      }),
    ).toBe("not-found");
  });

  it("maps every other failure to error, never not-found", () => {
    for (const error of [
      { statusCode: 500, message: "خطای سرور" },
      { message: "Rejected" },
      new Error("Network Error"),
      null,
      "boom",
    ]) {
      expect(classifyCustomerDetailResult({ ok: false, error })).toBe("error");
    }
  });
});

describe("customerDetailErrorMessage", () => {
  it("keeps the server's Persian message", () => {
    expect(
      customerDetailErrorMessage({ statusCode: 500, message: "خطای سرور" }),
    ).toBe("خطای سرور");
  });

  it("never shows a Latin-only default", () => {
    expect(customerDetailErrorMessage({ message: "Rejected" })).toBe(
      CUSTOMER_DETAIL_ERROR_FALLBACK,
    );
  });
});

describe("customerTabLink", () => {
  it("never carries the phone in the URL — it travels via session storage", () => {
    expect(COMPLAINTS_SEARCH_STORAGE_KEY).toBe("avyd:complaints-search");
    expect(customerTabLink("complaints", "09123456789").href).toBe(
      "/dashboard/complaints",
    );
    expect(customerTabLink("complaints", "09123456789").href).not.toContain(
      "09123456789",
    );
  });

  it("points at the plain page when the customer has no phone", () => {
    expect(customerTabLink("complaints", "").href).toBe(
      "/dashboard/complaints",
    );
    expect(customerTabLink("complaints", "   ").href).toBe(
      "/dashboard/complaints",
    );
  });

  it("carries a title and a description", () => {
    const link = customerTabLink("complaints", "0912");
    expect(link.title).not.toBe("");
    expect(link.description).not.toBe("");
  });
});

describe("buildCustomerNotesPayload", () => {
  it("builds the exact update body and trims the note", () => {
    expect(
      buildCustomerNotesPayload("c-1", "  مشتری وفادار  ", '{"tags": ["vip"]}'),
    ).toEqual({
      ok: true,
      body: {
        id: "c-1",
        notes: "مشتری وفادار",
        preferences: { tags: ["vip"] },
      },
    });
  });

  it("clears preferences when the box is empty", () => {
    expect(buildCustomerNotesPayload("c-1", "", "")).toEqual({
      ok: true,
      body: { id: "c-1", notes: "", preferences: null },
    });
  });

  it("refuses to send unparseable preferences", () => {
    const payload = buildCustomerNotesPayload("c-1", "note", "{broken");
    expect(payload.ok).toBe(false);
    if (!payload.ok) expect(payload.message).toContain("JSON");
  });
});
