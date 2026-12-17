import { describe, expect, it } from "vitest";
import {
  supplierContact,
  supplierFormDefaults,
  supplierListParams,
  supplierStatusLabel,
  supplierTone,
  toCreateSupplierBody,
  toUpdateSupplierBody,
  type SupplierType,
} from "./suppliers";

/**
 * Supplier helper pins: the list badge, the exact create/update bodies
 * (`forbidNonWhitelisted` rejects anything extra) and the email-clear rule.
 */

const supplier: SupplierType = {
  id: "s1",
  name: "  آرد تهران  ",
  phone: " 09120000000 ",
  email: "supplier@example.com",
  address: "خیابان اول",
  notes: "",
  isActive: true,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
};

describe("supplier display helpers", () => {
  it("prefers the phone, falls back to the email, then a dash", () => {
    expect(supplierContact({ phone: "0912", email: "a@b.c" })).toBe("0912");
    expect(supplierContact({ phone: "  ", email: "a@b.c" })).toBe("a@b.c");
    expect(supplierContact({ phone: "", email: "" })).toBe("—");
  });

  it("maps the active flag to a tone and a Persian label", () => {
    expect(supplierTone(true)).toBe("success");
    expect(supplierTone(false)).toBe("neutral");
    expect(supplierStatusLabel(true)).toBe("فعال");
    expect(supplierStatusLabel(false)).toBe("غیرفعال");
  });
});

describe("supplierListParams", () => {
  it("trims the search and omits an empty one", () => {
    expect(supplierListParams({ search: "  آرد ", page: 2, limit: 10 })).toEqual({
      search: "آرد",
      isActive: undefined,
      page: 2,
      limit: 10,
    });
    expect(supplierListParams({ search: "   " }).search).toBeUndefined();
  });

  it("keeps an explicit false active filter (archived only)", () => {
    expect(supplierListParams({ isActive: false }).isActive).toBe(false);
  });
});

describe("supplierFormDefaults", () => {
  it("starts empty and active for a new supplier", () => {
    expect(supplierFormDefaults(null)).toEqual({
      name: "",
      phone: "",
      email: "",
      address: "",
      notes: "",
      isActive: true,
    });
  });

  it("copies an existing supplier", () => {
    expect(supplierFormDefaults(supplier)).toMatchObject({
      name: supplier.name,
      email: supplier.email,
      isActive: true,
    });
  });
});

describe("toCreateSupplierBody", () => {
  it("trims the name and omits every empty optional field", () => {
    expect(
      toCreateSupplierBody({
        name: "  آرد تهران ",
        phone: " ",
        email: "",
        address: "",
        notes: "",
        isActive: true,
      })
    ).toEqual({ name: "آرد تهران" });
  });

  it("keeps filled fields", () => {
    expect(
      toCreateSupplierBody({
        name: "آرد",
        phone: "0912",
        email: "a@b.c",
        address: "تهران",
        notes: "توضیح",
        isActive: false,
      })
    ).toEqual({
      name: "آرد",
      phone: "0912",
      email: "a@b.c",
      address: "تهران",
      notes: "توضیح",
    });
  });
});

describe("toUpdateSupplierBody", () => {
  it("sends an empty email as null so a stored address can be cleared", () => {
    const body = toUpdateSupplierBody("s1", {
      name: " آرد ",
      phone: "",
      email: " ",
      address: "",
      notes: "",
      isActive: false,
    });
    expect(body).toEqual({
      id: "s1",
      name: "آرد",
      phone: "",
      email: null,
      address: "",
      notes: "",
      isActive: false,
    });
  });

  it("keeps a real email and trims it", () => {
    const body = toUpdateSupplierBody("s1", {
      ...supplierFormDefaults(supplier),
      email: "  new@example.com ",
    });
    expect(body.email).toBe("new@example.com");
  });
});
