import { describe, expect, it } from "vitest";
import { objectToFormData } from "./form-data";

describe("objectToFormData", () => {
  it("appends primitives as strings", () => {
    const fd = objectToFormData({ name: "سارا", age: 30 });
    expect(fd.get("name")).toBe("سارا");
    expect(fd.get("age")).toBe("30");
  });

  it("nests objects with bracket keys", () => {
    const fd = objectToFormData({ user: { name: "سارا", city: "تهران" } });
    expect(fd.get("user[name]")).toBe("سارا");
    expect(fd.get("user[city]")).toBe("تهران");
  });

  it("serializes arrays with index bracket keys", () => {
    const fd = objectToFormData({ days: ["شنبه", "یکشنبه"] });
    expect(fd.get("days[0]")).toBe("شنبه");
    expect(fd.get("days[1]")).toBe("یکشنبه");
  });

  it("appends a [] marker for an empty array so the backend can clear the list", () => {
    const fd = objectToFormData({ ordering_methods: [] });
    expect(fd.get("ordering_methods")).toBe("[]");
    expect(fd.getAll("ordering_methods")).toHaveLength(1);
  });

  it("appends the [] marker with nested bracket keys", () => {
    const fd = objectToFormData({ user: { tags: [] } });
    expect(fd.get("user[tags]")).toBe("[]");
  });

  it("appends Files as-is", () => {
    const file = new File(["x"], "logo.png", { type: "image/png" });
    const fd = objectToFormData({ logo: file });
    expect(fd.get("logo")).toBeInstanceOf(File);
  });

  it("appends Dates as ISO strings", () => {
    const fd = objectToFormData({ at: new Date("2026-10-16T10:00:00.000Z") });
    expect(fd.get("at")).toBe("2026-10-16T10:00:00.000Z");
  });

  it("skips null and undefined values", () => {
    const fd = objectToFormData({ a: 1, b: null, c: undefined });
    expect(fd.has("a")).toBe(true);
    expect(fd.has("b")).toBe(false);
    expect(fd.has("c")).toBe(false);
  });
});

/**
 * Wire contract for issue #37: business_license_number and tax_id are strings
 * in UpdateUserInfoDto, so the admin must never send them as a number. The
 * multipart transport carries every field value as a string; these specs pin
 * that down for every input shape a business owner can type.
 */
describe("objectToFormData string identifiers", () => {
  it("sends all-digit identifiers as strings", () => {
    const fd = objectToFormData({
      business_license_number: "14012345678",
      tax_id: "1234567890",
    });

    expect(fd.get("business_license_number")).toBe("14012345678");
    expect(fd.get("tax_id")).toBe("1234567890");
    expect(typeof fd.get("business_license_number")).toBe("string");
    expect(typeof fd.get("tax_id")).toBe("string");
  });

  it("keeps leading-zero, Persian-digit and mixed values verbatim", () => {
    const fd = objectToFormData({
      tax_id: "0012345678",
      business_license_number: "۱۴۰۱۲۳۴۵۶۷۸",
    });
    const mixed = objectToFormData({ tax_id: "AB-12345" });

    expect(fd.get("tax_id")).toBe("0012345678");
    expect(fd.get("business_license_number")).toBe("۱۴۰۱۲۳۴۵۶۷۸");
    expect(mixed.get("tax_id")).toBe("AB-12345");
  });

  it("sends a long identifier verbatim without precision loss", () => {
    const id = "140123456789012345678";
    const fd = objectToFormData({ business_license_number: id });

    expect(fd.get("business_license_number")).toBe(id);
  });

  it("omits empty/optional identifiers instead of sending a bogus value", () => {
    const fd = objectToFormData({
      tax_id: undefined,
      business_license_number: null,
    });

    expect(fd.has("tax_id")).toBe(false);
    expect(fd.has("business_license_number")).toBe(false);
  });

  it("stringifies a numeric input shape so the wire type stays a string", () => {
    const fd = objectToFormData({ tax_id: 1234567890 });

    expect(fd.get("tax_id")).toBe("1234567890");
    expect(typeof fd.get("tax_id")).toBe("string");
  });
});
