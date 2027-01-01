import { describe, it, expect } from "vitest";
import { formatNumber } from "@/libs/price";
import { unitShortLabel } from "./schemas";
import {
  EXPIRY_SOON_DAYS,
  baseUnitLabel,
  classifyStockSubmitFailure,
  daysUntilExpiry,
  expiryTone,
  formatBaseQuantity,
  formatFaDate,
  formatStockQty,
  fromBaseQuantity,
  inventoryListHeading,
  isStaleStockSnapshot,
  naturalUnitForBase,
  nextBatchId,
  parseQtyInput,
  previewBaseQuantity,
  roundQty,
  stockHealthBadge,
  stockTone,
  toBaseQuantity,
  unitCostForDisplay,
  unitOptionsForBase,
} from "./stock";

/**
 * Stock helper pins: the list/detail badges read their tone from here, and a
 * wrong boundary parks every row on the wrong colour — zero stock reading
 * "low" instead of "out", the minimum reading "ok", an expiry of exactly 7
 * days reading "fresh". Pure helpers only, no DOM.
 */

describe("stockTone", () => {
  it("marks zero and negative stock as out (danger)", () => {
    expect(stockTone(0, 10)).toBe("danger");
    expect(stockTone(-3, 10)).toBe("danger");
    expect(stockTone(-3, 0)).toBe("danger");
  });

  it("marks stock exactly at the minimum as low (boundary, warning)", () => {
    expect(stockTone(10, 10)).toBe("warning");
  });

  it("marks stock below the minimum but above zero as low (warning)", () => {
    expect(stockTone(4, 10)).toBe("warning");
  });

  it("marks stock above the minimum as ok (neutral)", () => {
    expect(stockTone(11, 10)).toBe("neutral");
    expect(stockTone(100, 0)).toBe("neutral");
  });

  it("falls back to neutral for unknown quantities", () => {
    expect(stockTone(NaN, 10)).toBe("neutral");
    expect(stockTone(Infinity, 10)).toBe("neutral");
  });
});

describe("expiryTone", () => {
  it("marks past dates as expired (danger)", () => {
    expect(expiryTone(-1)).toBe("danger");
    expect(expiryTone(-30)).toBe("danger");
  });

  it("marks today and the 7-day boundary as soon (warning)", () => {
    expect(expiryTone(0)).toBe("warning");
    expect(expiryTone(1)).toBe("warning");
    expect(expiryTone(EXPIRY_SOON_DAYS)).toBe("warning");
  });

  it("marks later dates as fresh (neutral)", () => {
    expect(expiryTone(EXPIRY_SOON_DAYS + 1)).toBe("neutral");
    expect(expiryTone(90)).toBe("neutral");
  });

  it("falls back to neutral for unknown input", () => {
    expect(expiryTone(null)).toBe("neutral");
    expect(expiryTone(undefined)).toBe("neutral");
    expect(expiryTone(NaN)).toBe("neutral");
  });
});

describe("daysUntilExpiry", () => {
  it("returns null without a date or with garbage", () => {
    expect(daysUntilExpiry(null)).toBeNull();
    expect(daysUntilExpiry(undefined)).toBeNull();
    expect(daysUntilExpiry("")).toBeNull();
    expect(daysUntilExpiry("not-a-date")).toBeNull();
  });

  it("is negative for a long-past date and positive for a far-future date", () => {
    expect(daysUntilExpiry("2000-01-01")).toBeLessThan(0);
    expect(daysUntilExpiry("2100-01-01")).toBeGreaterThan(EXPIRY_SOON_DAYS);
  });
});

describe("formatStockQty", () => {
  it("passes numbers through the shared Persian formatter", () => {
    expect(formatStockQty(1500)).toBe("۱٬۵۰۰");
    expect(formatStockQty(0)).toBe("۰");
  });

  it("prints the missing marker when there is nothing to print", () => {
    expect(formatStockQty(null)).toBe("—");
    expect(formatStockQty(undefined)).toBe("—");
  });
});

describe("unit helpers", () => {
  it("labels the storage base units in Persian", () => {
    expect(baseUnitLabel("g")).toBe("گرم");
    expect(baseUnitLabel("ml")).toBe("میلی‌لیتر");
    expect(baseUnitLabel("pcs")).toBe("عدد");
    expect(baseUnitLabel("kg")).toBe("کیلوگرم (kg)");
  });

  it("offers only the item's own unit family on a movement form", () => {
    expect(unitOptionsForBase("g").map((u) => u.id)).toEqual(["kg", "g"]);
    expect(unitOptionsForBase("ml").map((u) => u.id)).toEqual(["liter", "ml"]);
    expect(unitOptionsForBase("pcs").map((u) => u.id)).toEqual(["عدد"]);
    // An unknown base stays permissive rather than hiding every option.
    expect(unitOptionsForBase("box").length).toBeGreaterThan(3);
  });

  it("starts mass on kg, volume on liter and counts on عدد", () => {
    expect(naturalUnitForBase("g")).toBe("kg");
    expect(naturalUnitForBase("ml")).toBe("liter");
    expect(naturalUnitForBase("pcs")).toBe("عدد");
  });

  it("converts an entered quantity into the storage base", () => {
    expect(toBaseQuantity(2, "kg")).toBe(2000);
    expect(toBaseQuantity(500, "g")).toBe(500);
    expect(toBaseQuantity(1.5, "liter")).toBe(1500);
    expect(toBaseQuantity(250, "ml")).toBe(250);
    expect(toBaseQuantity(3, "عدد")).toBe(3);
  });

  it("converts a stored base quantity back into the natural unit", () => {
    expect(fromBaseQuantity(5000, "g")).toBe(5);
    expect(fromBaseQuantity(1500, "ml")).toBe(1.5);
    expect(fromBaseQuantity(4, "pcs")).toBe(4);
  });

  it("previews the balance after a movement in base units", () => {
    expect(previewBaseQuantity(5000, 2, "kg")).toBe(7000);
    expect(previewBaseQuantity(5000, -1, "kg")).toBe(4000);
  });
});

describe("formatBaseQuantity", () => {
  it("shows a kilo or more in the natural unit", () => {
    expect(formatBaseQuantity(5000, "g")).toBe(
      `${formatNumber(5)} کیلوگرم`,
    );
    expect(formatBaseQuantity(1500, "ml")).toBe(
      `${formatNumber(1.5)} لیتر`,
    );
  });

  it("keeps smaller quantities in the base unit", () => {
    expect(formatBaseQuantity(500, "g")).toBe(
      `${formatNumber(500)} گرم`,
    );
    expect(formatBaseQuantity(250, "ml")).toBe(
      `${formatNumber(250)} میلی‌لیتر`,
    );
  });

  it("always shows counts in عدد, even at 1000+", () => {
    expect(formatBaseQuantity(1000, "pcs")).toBe(
      `${formatNumber(1000)} عدد`,
    );
  });

  it("shows the missing marker for an unreadable value", () => {
    expect(formatBaseQuantity(null, "g")).toBe("—");
    expect(formatBaseQuantity(undefined, "g")).toBe("—");
    expect(formatBaseQuantity("", "g")).toBe("—");
    expect(formatBaseQuantity(Number.NaN, "g")).toBe("—");
  });
});

describe("unitCostForDisplay", () => {
  it("restates a per-gram cost per kilo so it never rounds to zero", () => {
    expect(unitCostForDisplay(0.1, "g")).toEqual({
      value: 100,
      unit: "کیلوگرم",
    });
  });

  it("keeps a per-piece cost unchanged", () => {
    expect(unitCostForDisplay(2500, "pcs")).toEqual({
      value: 2500,
      unit: "عدد",
    });
  });
});

describe("unitShortLabel", () => {
  it("drops the Latin code from the input-unit label", () => {
    expect(unitShortLabel("kg")).toBe("کیلوگرم");
    expect(unitShortLabel("liter")).toBe("لیتر");
    expect(unitShortLabel("عدد")).toBe("عدد");
    expect(unitShortLabel("unknown")).toBe("unknown");
  });

  it("pairs the edit-form label with the natural-unit value it sends", () => {
    // 500 g is edited as 0.5 and sent with minStockUnit=kg — never 500 kg.
    expect(fromBaseQuantity(500, "g")).toBe(0.5);
    expect(unitShortLabel(naturalUnitForBase("g"))).toBe("کیلوگرم");
    expect(fromBaseQuantity(2000, "ml")).toBe(2);
    expect(unitShortLabel(naturalUnitForBase("ml"))).toBe("لیتر");
    expect(fromBaseQuantity(5, "pcs")).toBe(5);
    expect(unitShortLabel(naturalUnitForBase("pcs"))).toBe("عدد");
  });
});

describe("parseQtyInput", () => {
  it("reads Persian and Latin digits with a decimal point", () => {
    expect(parseQtyInput("2.5")).toBe(2.5);
    expect(parseQtyInput("۲٫۵")).toBe(2.5);
    expect(parseQtyInput("1,500")).toBe(1500);
    expect(parseQtyInput(3)).toBe(3);
  });

  it("returns null for an empty or unreadable box, never 0", () => {
    expect(parseQtyInput("")).toBeNull();
    expect(parseQtyInput("   ")).toBeNull();
    expect(parseQtyInput("abc")).toBeNull();
    expect(parseQtyInput(null)).toBeNull();
    expect(parseQtyInput(Number.NaN)).toBeNull();
  });

  it("keeps an entered zero distinguishable from empty", () => {
    expect(parseQtyInput("0")).toBe(0);
  });
});

describe("roundQty", () => {
  it("drops float noise beyond six decimals", () => {
    expect(roundQty(0.1 + 0.2)).toBe(0.3);
    expect(roundQty(1.23456789)).toBe(1.234568);
  });
});

describe("formatFaDate", () => {
  it("formats an ISO date in Persian and dashes the missing", () => {
    expect(formatFaDate("2026-12-01T00:00:00.000Z")).not.toBe("—");
    expect(formatFaDate("2026-12-01T00:00:00.000Z")).toMatch(/[۰-۹]/);
    expect(formatFaDate(null)).toBe("—");
    expect(formatFaDate("not-a-date")).toBe("—");
  });
});

describe("stockHealthBadge", () => {
  it("flags negative stock with its own alarm, never the out badge", () => {
    expect(stockHealthBadge({ currentStock: -1, minStock: 10 })).toEqual({
      label: "موجودی منفی",
      tone: "danger",
    });
    expect(stockHealthBadge({ currentStock: -0.5, minStock: 0 })).toEqual({
      label: "موجودی منفی",
      tone: "danger",
    });
  });

  it("flags exactly zero as out, even when the minimum is zero", () => {
    expect(stockHealthBadge({ currentStock: 0, minStock: 10 })).toEqual({
      label: "ناموجود",
      tone: "danger",
    });
    expect(stockHealthBadge({ currentStock: 0, minStock: 0 })).toEqual({
      label: "ناموجود",
      tone: "danger",
    });
  });

  it("flags positive stock at or below the minimum as low", () => {
    expect(stockHealthBadge({ currentStock: 4, minStock: 10 })).toEqual({
      label: "کم‌موجودی",
      tone: "warning",
    });
    expect(stockHealthBadge({ currentStock: 10, minStock: 10 })).toEqual({
      label: "کم‌موجودی",
      tone: "warning",
    });
  });

  it("renders no badge above the minimum (never «مناسب»)", () => {
    expect(stockHealthBadge({ currentStock: 11, minStock: 10 })).toBeNull();
    expect(stockHealthBadge({ currentStock: 5, minStock: 0 })).toBeNull();
  });

  it("renders no badge for an unreadable quantity", () => {
    expect(stockHealthBadge({ currentStock: Number.NaN, minStock: 10 })).toBeNull();
    expect(stockHealthBadge({ currentStock: Infinity, minStock: 10 })).toBeNull();
    expect(stockHealthBadge({ currentStock: -Infinity, minStock: 10 })).toBeNull();
  });
});

describe("nextBatchId", () => {
  const batch = (id: string, remainingQty: number, isDepleted = false) => ({
    _id: id,
    remainingQty,
    isDepleted,
  });

  it("takes the first batch still holding stock", () => {
    expect(nextBatchId([batch("a", 5), batch("b", 3)])).toBe("a");
  });

  it("skips depleted batches and emptied ones, in array order", () => {
    expect(
      nextBatchId([batch("a", 0, true), batch("b", 3), batch("c", 9)]),
    ).toBe("b");
    // A positive remainder behind the depleted flag is still spent.
    expect(nextBatchId([batch("a", 3, true), batch("b", 2)])).toBe("b");
    expect(nextBatchId([batch("a", 0, false), batch("b", 2)])).toBe("b");
  });

  it("is null when every batch is spent, and for no batches", () => {
    expect(nextBatchId([batch("a", 0, true), batch("b", 0, true)])).toBeNull();
    expect(nextBatchId([])).toBeNull();
  });
});

describe("inventoryListHeading", () => {
  it("names the low-stock view first, then the all-items view", () => {
    expect(inventoryListHeading({ lowStock: true, includeInactive: false })).toBe(
      "کالاهای کم‌موجود",
    );
    expect(inventoryListHeading({ lowStock: true, includeInactive: true })).toBe(
      "کالاهای کم‌موجود",
    );
    expect(inventoryListHeading({ lowStock: false, includeInactive: true })).toBe(
      "همه کالاها",
    );
    expect(inventoryListHeading({ lowStock: false, includeInactive: false })).toBe(
      "کالاهای فعال",
    );
  });
});

describe("isStaleStockSnapshot", () => {
  it("is fresh when the values agree, float noise included", () => {
    expect(isStaleStockSnapshot(5, 5)).toBe(false);
    expect(isStaleStockSnapshot(0.1 + 0.2, 0.3)).toBe(false);
    expect(isStaleStockSnapshot(1, 1 + 1e-10)).toBe(false);
  });

  it("is stale once the change is real", () => {
    expect(isStaleStockSnapshot(5, 6)).toBe(true);
    expect(isStaleStockSnapshot(5, 4.5)).toBe(true);
    expect(isStaleStockSnapshot(1, 1 + 1e-6)).toBe(true);
  });

  it("compares non-finite values as-is", () => {
    expect(isStaleStockSnapshot(Infinity, Infinity)).toBe(false);
    expect(isStaleStockSnapshot(Infinity, 5)).toBe(true);
    expect(isStaleStockSnapshot(Number.NaN, Number.NaN)).toBe(true);
  });
});

describe("classifyStockSubmitFailure", () => {
  it("treats the bare-string network rejection as a lost response", () => {
    expect(classifyStockSubmitFailure("خطای ناشناخته رخ داد.")).toBe("unknown");
  });

  it("treats an axios-like error with no usable response as lost", () => {
    expect(classifyStockSubmitFailure({ response: {} })).toBe("unknown");
    expect(classifyStockSubmitFailure(new Error("Network Error"))).toBe("unknown");
    expect(classifyStockSubmitFailure({ request: {} })).toBe("unknown");
  });

  it("treats a server answer as a definite failure", () => {
    expect(
      classifyStockSubmitFailure({
        response: { data: { message: "x", statusCode: 400 } },
      }),
    ).toBe("failed");
    expect(
      classifyStockSubmitFailure({
        statusCode: 400,
        success: false,
        message: "نامعتبر",
        data: null,
      }),
    ).toBe("failed");
    expect(classifyStockSubmitFailure(null)).toBe("failed");
    // A numeric HTTP status with no body still proves the server answered.
    expect(classifyStockSubmitFailure({ response: { status: 500 } })).toBe(
      "failed",
    );
  });

  it("treats a bare axios-flagged error with no response as lost", () => {
    expect(classifyStockSubmitFailure({ isAxiosError: true })).toBe("unknown");
  });
});
