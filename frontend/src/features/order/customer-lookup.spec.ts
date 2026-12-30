import { describe, expect, it } from "vitest";
import {
  CUSTOMER_LOOKUP_MAX_LENGTH,
  CUSTOMER_LOOKUP_MIN_LENGTH,
  buildCustomerLookupQuery,
  normalizeCustomerLookupSearch,
  parseCustomerLookupResponse,
} from "./customer-lookup";

describe("normalizeCustomerLookupSearch", () => {
  it("trims and converts Persian and Arabic-Indic digits to Latin", () => {
    expect(normalizeCustomerLookupSearch("  ۰۹۱۲۳۴۵۶۷۸۹  ")).toBe(
      "09123456789",
    );
    expect(normalizeCustomerLookupSearch("٠٩١٢٣٤٥٦٧٨٩")).toBe("09123456789");
    expect(normalizeCustomerLookupSearch("  سارا  ")).toBe("سارا");
  });

  it.each([
    ["+98 912 345 6789", "09123456789"],
    ["0098 912 345 6789", "09123456789"],
    ["989123456789", "09123456789"],
    ["9123456789", "09123456789"],
    ["0912-345-6789", "09123456789"],
    ["(0912) 345 6789", "09123456789"],
    ["۰۹۱۲ ۳۴۵ ۶۷۸۹", "09123456789"],
  ])("folds phone-like search %s to %s", (raw, expected) => {
    expect(normalizeCustomerLookupSearch(raw)).toBe(expected);
  });

  it("preserves name searches and partial numeric typing", () => {
    expect(normalizeCustomerLookupSearch("  سارا محمدی  ")).toBe(
      "سارا محمدی",
    );
    expect(normalizeCustomerLookupSearch("۰۹۱۲")).toBe("0912");
    expect(normalizeCustomerLookupSearch("091")).toBe("091");
  });

  it("returns an empty string for non-string input", () => {
    expect(normalizeCustomerLookupSearch(undefined as never)).toBe("");
  });
});

describe("buildCustomerLookupQuery", () => {
  it("builds the exact query object with the normalized search", () => {
    const query = buildCustomerLookupQuery("  ۰۹۱۲  ");

    expect(query).toEqual({ search: "0912" });
    expect(Object.keys(query ?? {})).toEqual(["search"]);
  });

  it("waits until the normalized term reaches the minimum length", () => {
    expect(CUSTOMER_LOOKUP_MIN_LENGTH).toBe(3);
    expect(buildCustomerLookupQuery("")).toBeNull();
    expect(buildCustomerLookupQuery("   ")).toBeNull();
    expect(buildCustomerLookupQuery("۰۹")).toBeNull();
    expect(buildCustomerLookupQuery("علی")).toEqual({ search: "علی" });
    expect(buildCustomerLookupQuery("091")).toEqual({ search: "091" });
  });

  it("sends a canonical phone number for a formatted phone search", () => {
    expect(buildCustomerLookupQuery("+98 912 345 6789")).toEqual({
      search: "09123456789",
    });
  });

  it("clips a pasted term to the backend's 80-character limit", () => {
    const long = "ب".repeat(CUSTOMER_LOOKUP_MAX_LENGTH + 20);

    expect(buildCustomerLookupQuery(long)?.search).toBe(
      long.slice(0, CUSTOMER_LOOKUP_MAX_LENGTH),
    );
  });
});

describe("parseCustomerLookupResponse", () => {
  it("reads safe rows from the envelope and strips extra server fields", () => {
    const rows = parseCustomerLookupResponse({
      success: true,
      data: [
        {
          id: "c-1",
          name: "سارا",
          phone: "09120000000",
          notes: "private",
          preferences: { allergies: ["nuts"] },
        },
        { id: "c-2", name: "  علی  ", phone: " 09121111111 " },
      ],
    });

    expect(rows).toEqual([
      { id: "c-1", name: "سارا", phone: "09120000000" },
      { id: "c-2", name: "علی", phone: "09121111111" },
    ]);
    expect(rows[0]).not.toHaveProperty("notes");
    expect(rows[0]).not.toHaveProperty("preferences");
  });

  it("defaults a missing or non-string name to an empty string", () => {
    expect(
      parseCustomerLookupResponse({
        data: [
          { id: "c-1", phone: "09120000000" },
          { id: "c-2", name: 42, phone: "09121111111" },
        ],
      }),
    ).toEqual([
      { id: "c-1", name: "", phone: "09120000000" },
      { id: "c-2", name: "", phone: "09121111111" },
    ]);
  });

  it("drops malformed rows instead of crashing", () => {
    const rows = parseCustomerLookupResponse({
      data: [
        null,
        "customer",
        ["array"],
        {},
        { id: "", name: "بدون شناسه", phone: "09120000000" },
        { id: "c-1", name: "بدون تلفن", phone: "" },
        { id: 7, name: "شناسه غیر رشته", phone: "09121111111" },
        { id: "c-2", name: "معتبر", phone: "09122222222" },
      ],
    });

    expect(rows).toEqual([
      { id: "c-2", name: "معتبر", phone: "09122222222" },
    ]);
  });

  it("tolerates a missing, non-array or non-object payload", () => {
    expect(parseCustomerLookupResponse(undefined)).toEqual([]);
    expect(parseCustomerLookupResponse(null)).toEqual([]);
    expect(parseCustomerLookupResponse({ data: null })).toEqual([]);
    expect(parseCustomerLookupResponse({ data: { id: "c-1" } })).toEqual([]);
    expect(parseCustomerLookupResponse("oops")).toEqual([]);
  });
});
