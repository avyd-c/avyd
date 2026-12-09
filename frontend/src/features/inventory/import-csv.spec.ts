import { describe, it, expect } from "vitest";
import {
  IMPORT_CSV_MAX_ROWS,
  parseInventoryCsv,
  parseInventoryCsvReport,
} from "./import-csv";
import { importReasonLabel } from "./schemas";

describe("parseInventoryCsv", () => {
  it("maps headers regardless of column order", () => {
    const csv = ["description,unit,name,minStock", "آرد قنادی,kg,آرد,10"].join(
      "\n"
    );
    const rows = parseInventoryCsv(csv);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      name: "آرد",
      unit: "kg",
      minStock: 10,
      description: "آرد قنادی",
    });
  });

  it("trims whitespace around headers and cells", () => {
    const csv = "  name , unit , minStock  \n  آرد  ,  kg ,  5  ";
    const rows = parseInventoryCsv(csv);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ name: "آرد", unit: "kg", minStock: 5 });
  });

  it("skips empty lines and ignores extra columns", () => {
    const csv = [
      "name,unit,minStock,extra",
      "",
      "آرد,kg,5,whatever",
      "   ",
      "شکر,g,2,whatever",
      "",
    ].join("\n");
    const rows = parseInventoryCsv(csv);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ name: "آرد", unit: "kg" });
    expect(rows[1]).toMatchObject({ name: "شکر", unit: "g" });
    expect(rows[0]).not.toHaveProperty("extra");
  });

  it("parses allowNegative true/false and minStockUnit", () => {
    const csv = [
      "name,unit,minStock,minStockUnit,allowNegative",
      "آرد,kg,5,g,true",
      "شکر,g,,kg,FALSE",
    ].join("\n");
    const rows = parseInventoryCsv(csv);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      minStockUnit: "g",
      allowNegative: true,
    });
    expect(rows[1]).toMatchObject({ allowNegative: false });
    expect(rows[1].minStock).toBeUndefined();
  });

  it("caps data rows at 40", () => {
    expect(IMPORT_CSV_MAX_ROWS).toBe(40);
    const body = Array.from({ length: 60 }, (_, i) => `آیتم ${i},kg,1`).join(
      "\n"
    );
    const rows = parseInventoryCsv(`name,unit,minStock\n${body}`);
    expect(rows).toHaveLength(40);
  });

  it("reports truncation count via parseInventoryCsvReport", () => {
    const body = Array.from({ length: 60 }, (_, i) => `آیتم ${i},kg,1`).join(
      "\n"
    );
    const report = parseInventoryCsvReport(`name,unit,minStock\n${body}`);
    expect(report.rows).toHaveLength(40);
    expect(report.total).toBe(60);
    expect(report.truncated).toBe(20);
  });

  it("returns an empty array for empty or headerless input", () => {
    expect(parseInventoryCsv("")).toEqual([]);
    expect(parseInventoryCsv("   \n  \n")).toEqual([]);
  });
});

describe("importReasonLabel", () => {
  it("turns a backend i18n key into a Persian reason", () => {
    expect(importReasonLabel("inventory.unit_mismatch")).toBe(
      "واحد با واحد این آیتم هم‌خوانی ندارد"
    );
    expect(importReasonLabel("inventory.invalid_unit")).toBe(
      "واحد انتخاب‌شده پشتیبانی نمی‌شود"
    );
  });

  it("keeps an unknown key visible instead of hiding it", () => {
    expect(importReasonLabel("inventory.something_new")).toBe(
      "inventory.something_new"
    );
    expect(importReasonLabel(undefined)).toBe("—");
    expect(importReasonLabel(null)).toBe("—");
  });
});
