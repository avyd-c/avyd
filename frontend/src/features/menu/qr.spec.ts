import { describe, expect, it } from "vitest";
import { menuTableUrl, qrImageSrc, qrPageState, tableNumbers } from "./qr";

const menu = { id: "m1", slug: "cafe", name: "کافه" };

describe("qrPageState (#117)", () => {
  it("stays loading until the requested menu arrives", () => {
    expect(
      qrPageState({ menu: null, menuId: "m1", pending: false, error: null })
    ).toBe("loading");
    expect(
      qrPageState({ menu: null, menuId: "m1", pending: true, error: null })
    ).toBe("loading");
  });

  it("never treats another menu's cached payload as this page's menu", () => {
    const stale = { ...menu, id: "m2" };
    expect(
      qrPageState({ menu: stale, menuId: "m1", pending: true, error: null })
    ).toBe("loading");
    expect(
      qrPageState({ menu: stale, menuId: "m1", pending: false, error: null })
    ).toBe("error");
  });

  it("errors instead of loading forever when a stale menu cannot be replaced", () => {
    // The stuck case: a fulfilled payload that never replaced the stale menu
    // leaves pending=false and error=null, so loading would never end.
    const stale = { ...menu, id: "m2" };
    expect(
      qrPageState({ menu: stale, menuId: "m1", pending: false, error: null })
    ).toBe("error");
  });

  it("is ready only with the matching menu and a non-empty slug", () => {
    expect(
      qrPageState({ menu, menuId: "m1", pending: false, error: null })
    ).toBe("ready");
    // A background refetch keeps the printable sheet.
    expect(qrPageState({ menu, menuId: "m1", pending: true, error: null })).toBe(
      "ready"
    );
    expect(
      qrPageState({ menu, menuId: "m1", pending: false, error: new Error("x") })
    ).toBe("ready");
  });

  it("reports an error after a failed load", () => {
    expect(
      qrPageState({
        menu: null,
        menuId: "m1",
        pending: false,
        error: new Error("x"),
      })
    ).toBe("error");
  });

  it("treats a matching menu with a blank slug as unusable, not ready", () => {
    const blank = { ...menu, slug: "   " };
    expect(
      qrPageState({ menu: blank, menuId: "m1", pending: false, error: null })
    ).toBe("error");
    expect(
      qrPageState({ menu: blank, menuId: "m1", pending: true, error: null })
    ).toBe("loading");
  });

  it("stays loading when the route id is not available yet", () => {
    expect(
      qrPageState({ menu, menuId: "", pending: false, error: null })
    ).toBe("loading");
  });
});

describe("tableNumbers (#117)", () => {
  it("always renders at least one table", () => {
    expect(tableNumbers(0)).toEqual([1]);
    expect(tableNumbers(-5)).toEqual([1]);
    expect(tableNumbers(Number.NaN)).toEqual([1]);
  });

  it("floors fractions", () => {
    expect(tableNumbers(2.9)).toEqual([1, 2]);
  });

  it("caps at 100", () => {
    const tables = tableNumbers(250);
    expect(tables).toHaveLength(100);
    expect(tables[99]).toBe(100);
  });
});

describe("menuTableUrl (#117)", () => {
  it("returns empty without a slug so nothing can be encoded", () => {
    expect(menuTableUrl("https://avyd.ir", "", 1)).toBe("");
    expect(menuTableUrl("https://avyd.ir", "   ", 1)).toBe("");
  });

  it("builds /menu/<slug> with the table query and trims the origin", () => {
    expect(menuTableUrl("https://avyd.ir/", "cafe", 2)).toBe(
      "https://avyd.ir/menu/cafe?table=2"
    );
    expect(menuTableUrl("", "cafe", 1)).toBe("/menu/cafe?table=1");
    expect(menuTableUrl("  ", "cafe", 1)).toBe("/menu/cafe?table=1");
  });

  it("encodes the slug", () => {
    expect(menuTableUrl("https://avyd.ir", "cafe/1", 1)).toBe(
      "https://avyd.ir/menu/cafe%2F1?table=1"
    );
  });
});

describe("qrImageSrc (#117)", () => {
  it("never asks the external service for an empty payload", () => {
    expect(qrImageSrc("")).toBe("");
    expect(qrImageSrc("   ")).toBe("");
  });

  it("encodes the URL and pins the size", () => {
    const url = "https://avyd.ir/menu/cafe?table=1";
    expect(qrImageSrc(url)).toBe(
      `https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(
        url
      )}`
    );
    expect(qrImageSrc("x", 90)).toContain("size=90x90");
  });
});
