import { describe, expect, it } from "vitest";
import {
  buildCreateInventoryCountBody,
  buildUpdateInventoryCountBody,
  countCanApprove,
  countCanCancel,
  countCanDelete,
  countCanEdit,
  countCanSubmit,
  countedLineCount,
  countIsComplete,
  countLineInputValue,
  countProgress,
  countVarianceBreakdown,
  formatVarianceInUnit,
  inventoryCountListParams,
  inventoryCountStatusLabel,
  inventoryCountStatusTone,
  previewVariance,
  varianceTone,
  type InventoryCountLineType,
  type InventoryCountType,
} from "./counts";

/**
 * Stock-count pins: progress/completeness gate the submit button, the
 * variance breakdown labels the approval summary, and the create/update
 * bodies must be exact (`forbidNonWhitelisted`) and in natural units.
 */

const countLine = (
  overrides: Partial<InventoryCountLineType> = {}
): InventoryCountLineType => ({
  id: "cl1",
  itemId: "i1",
  itemName: "آرد",
  baseUnit: "g",
  systemQty: 5000,
  countedQty: null,
  variance: null,
  ...overrides,
});

const count = (
  overrides: Partial<InventoryCountType> = {}
): InventoryCountType => ({
  id: "c1",
  status: "draft",
  notes: "",
  countedBy: null,
  approvedBy: null,
  countedAt: null,
  approvedAt: null,
  cancelledAt: null,
  resultingGroupId: null,
  lineCount: 2,
  varianceLineCount: 0,
  lines: [
    countLine(),
    countLine({ id: "cl2", itemId: "i2", itemName: "شکر", baseUnit: "pcs" }),
  ],
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  ...overrides,
});

const items = [
  { _id: "i1", name: "آرد", baseUnit: "g" },
  { _id: "i2", name: "شکر", baseUnit: "pcs" },
];

describe("status vocabulary", () => {
  it("labels every status", () => {
    expect(inventoryCountStatusLabel("draft")).toBe("پیش‌نویس");
    expect(inventoryCountStatusLabel("counted")).toBe("ارسال‌شده برای تأیید");
    expect(inventoryCountStatusLabel("approved")).toBe("تأییدشده");
    expect(inventoryCountStatusLabel("cancelled")).toBe("لغوشده");
    expect(inventoryCountStatusLabel("other")).toBe("other");
  });

  it("maps tones explicitly", () => {
    expect(inventoryCountStatusTone("approved")).toBe("success");
    expect(inventoryCountStatusTone("counted")).toBe("warning");
    expect(inventoryCountStatusTone("cancelled")).toBe("danger");
    expect(inventoryCountStatusTone("draft")).toBe("neutral");
  });
});

describe("progress and completeness", () => {
  it("is the share of counted lines", () => {
    expect(countProgress(count())).toBe(0);
    expect(
      countProgress(
        count({
          lines: [
            countLine({ countedQty: 5000, variance: 0 }),
            countLine({ id: "cl2", countedQty: 3, variance: 1 }),
          ],
        })
      )
    ).toBe(100);
  });

  it("counts the lines carrying a quantity, zero included", () => {
    expect(countedLineCount(count().lines)).toBe(0);
    expect(countedLineCount([])).toBe(0);
    expect(
      countedLineCount([
        countLine({ countedQty: 0, variance: 0 }),
        countLine({ id: "cl2" }),
        countLine({ id: "cl3", countedQty: 3, variance: 1 }),
      ])
    ).toBe(2);
  });

  it("is complete only when every line is counted", () => {
    expect(countIsComplete(count())).toBe(false);
    expect(
      countIsComplete(
        count({ lines: [countLine({ countedQty: 5000, variance: 0 })] })
      )
    ).toBe(true);
    expect(countIsComplete(count({ lines: [] }))).toBe(false);
  });
});

describe("variance", () => {
  const lines = [
    countLine({ countedQty: 6000, variance: 1000 }),
    countLine({ id: "b", countedQty: 4000, variance: -1000 }),
    countLine({ id: "c", countedQty: 0, variance: 0 }),
    countLine({ id: "d" }),
  ];

  it("counts lines by sign instead of summing mixed units", () => {
    expect(countVarianceBreakdown(lines)).toEqual({
      surplus: 1,
      shortage: 1,
      even: 1,
      uncounted: 1,
    });
  });

  it("formats a signed variance in the item's natural unit", () => {
    expect(formatVarianceInUnit(null, "g")).toBe("—");
    expect(formatVarianceInUnit(0, "g")).toBe("۰ گرم");
    expect(formatVarianceInUnit(1000, "g")).toBe("+۱ کیلوگرم");
    expect(formatVarianceInUnit(-500, "g")).toBe("−۵۰۰ گرم");
    expect(formatVarianceInUnit(3, "pcs")).toBe("+۳ عدد");
  });

  it("tones surplus green, shortage red and even/unknown muted", () => {
    expect(varianceTone(1)).toBe("success");
    expect(varianceTone(-1)).toBe("danger");
    expect(varianceTone(0)).toBe("neutral");
    expect(varianceTone(null)).toBe("neutral");
  });
});

describe("lifecycle predicates", () => {
  it("edits, deletes only drafts", () => {
    expect(countCanEdit("draft")).toBe(true);
    expect(countCanEdit("counted")).toBe(false);
    expect(countCanDelete("draft")).toBe(true);
    expect(countCanDelete("counted")).toBe(false);
  });

  it("submits only a complete draft", () => {
    expect(countCanSubmit(count())).toBe(false);
    expect(
      countCanSubmit(
        count({ lines: [countLine({ countedQty: 5000, variance: 0 })] })
      )
    ).toBe(true);
    expect(
      countCanSubmit(
        count({
          status: "counted",
          lines: [countLine({ countedQty: 5000, variance: 0 })],
        })
      )
    ).toBe(false);
  });

  it("approves only a counted snapshot", () => {
    expect(countCanApprove("counted")).toBe(true);
    expect(countCanApprove("draft")).toBe(false);
    expect(countCanApprove("approved")).toBe(false);
  });

  it("cancels draft and counted, never approved", () => {
    expect(countCanCancel("draft")).toBe(true);
    expect(countCanCancel("counted")).toBe(true);
    expect(countCanCancel("approved")).toBe(false);
  });
});

describe("inventoryCountListParams", () => {
  it("omits an empty status", () => {
    expect(inventoryCountListParams({ status: "", page: 1, limit: 10 })).toEqual({
      status: undefined,
      page: 1,
      limit: 10,
    });
  });
});

describe("buildCreateInventoryCountBody", () => {
  it("builds lines without a count first (counted is optional)", () => {
    const result = buildCreateInventoryCountBody({
      lines: [{ itemId: "i1", countedQty: "" }],
      items,
    });
    expect(result.body).toEqual({ lines: [{ itemId: "i1" }] });
  });

  it("sends a counted quantity in the item's natural unit", () => {
    const result = buildCreateInventoryCountBody({
      notes: " انبار اول ",
      lines: [{ itemId: "i1", countedQty: "2.5" }],
      items,
    });
    expect(result.body).toEqual({
      notes: "انبار اول",
      lines: [{ itemId: "i1", countedQty: 2.5, unit: "kg" }],
    });
  });

  it("rejects duplicates, unknown items and invalid quantities", () => {
    const result = buildCreateInventoryCountBody({
      lines: [
        { itemId: "i1", countedQty: "" },
        { itemId: "i1", countedQty: "" },
        { itemId: "missing", countedQty: "" },
        { itemId: "i2", countedQty: "-2" },
      ],
      items,
    });
    expect(result.body).toBeNull();
    expect(result.lineErrors).toEqual({
      1: "این کالا در فهرست تکراری است",
      2: "کالای انتخاب‌شده در انبار پیدا نشد",
      3: "مقدار شمارش‌شده معتبر نیست",
    });
    expect(result.generalError).toBe("ردیف‌های مشخص‌شده را اصلاح کنید");
  });

  it("requires at least one row", () => {
    const result = buildCreateInventoryCountBody({ lines: [], items });
    expect(result.body).toBeNull();
    expect(result.generalError).toBe("حداقل یک ردیف اضافه کنید");
  });
});

describe("buildUpdateInventoryCountBody", () => {
  const draft = count({
    lines: [
      countLine({ id: "cl1", baseUnit: "g" }),
      countLine({ id: "cl2", baseUnit: "pcs" }),
    ],
  });

  it("skips blank boxes and sends natural units", () => {
    const result = buildUpdateInventoryCountBody({
      count: draft,
      values: { cl1: "2.5", cl2: "  " },
    });
    expect(result.body).toEqual({
      countId: "c1",
      lines: [{ lineId: "cl1", countedQty: 2.5, unit: "kg" }],
    });
  });

  it("rejects a negative or unreadable value", () => {
    const result = buildUpdateInventoryCountBody({
      count: draft,
      values: { cl1: "-1" },
    });
    expect(result.body).toBeNull();
    expect(result.lineErrors.cl1).toBe("مقدار شمارش‌شده معتبر نیست");
  });

  it("allows a notes-only edit", () => {
    const result = buildUpdateInventoryCountBody({
      count: draft,
      values: {},
      notes: "یادداشت",
    });
    // `lines` must be absent: the backend DTO rejects an empty array.
    expect(result.body).toEqual({ countId: "c1", notes: "یادداشت" });
  });

  it("saves nothing when one line is invalid and another is valid", () => {
    const result = buildUpdateInventoryCountBody({
      count: draft,
      values: { cl1: "2.5", cl2: "-1" },
    });
    expect(result.body).toBeNull();
    expect(result.lineErrors.cl2).toBe("مقدار شمارش‌شده معتبر نیست");
    expect(result.generalError).toBe("مقادیر مشخص‌شده را اصلاح کنید");
  });

  it("refuses an edit with nothing entered", () => {
    const result = buildUpdateInventoryCountBody({ count: draft, values: {} });
    expect(result.body).toBeNull();
    expect(result.generalError).toBe("مقداری برای ذخیره وارد نشده است");
  });

  it("ignores a line id that is not on this count", () => {
    const result = buildUpdateInventoryCountBody({
      count: draft,
      values: { foreign: "1" },
    });
    expect(result.body).toBeNull();
  });
});

describe("countLineInputValue", () => {
  it("starts blank and converts base back to the natural unit", () => {
    expect(countLineInputValue(countLine())).toBe("");
    expect(
      countLineInputValue(countLine({ countedQty: 5000, variance: 0 }))
    ).toBe("5");
    expect(
      countLineInputValue(
        countLine({ baseUnit: "pcs", countedQty: 3, variance: 0 })
      )
    ).toBe("3");
  });
});

describe("previewVariance", () => {
  it("converts the typed natural unit to base before comparing", () => {
    // system has 5 kg; typing 6 (kg) is +1 kg = +1000 g
    expect(previewVariance(countLine({ systemQty: 5000 }), "6")).toBe(1000);
    expect(previewVariance(countLine({ systemQty: 5000 }), "4")).toBe(-1000);
  });

  it("is null for an empty or unreadable box", () => {
    expect(previewVariance(countLine(), "")).toBeNull();
    expect(previewVariance(countLine(), "abc")).toBeNull();
  });
});
