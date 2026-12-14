import { describe, expect, it } from "vitest";
import {
  EXPENSE_FILTER_OPTIONS,
  expenseFormToCreatePayload,
  expenseFormToUpdatePayload,
  expenseId,
  expenseListQuery,
  expenseToFormValues,
  formatExpenseAmount,
  isValidExpenseRange,
  localDayKey,
  sumExpenseAmounts,
  type ExpenseType,
} from "./expense";
import { expenseCategoryLabel, type ExpenseValues } from "./schemas";

const FROM = "2026-12-01T12:00:00.000Z";
const TO = "2026-12-31T12:00:00.000Z";

function expense(overrides: Partial<ExpenseType> = {}): ExpenseType {
  return {
    _id: "11111111-1111-1111-1111-111111111111",
    category: "rent",
    amount: 250000,
    date: FROM,
    note: "اجاره ماه",
    receiptMediaId: null,
    ...overrides,
  };
}

function values(overrides: Partial<ExpenseValues> = {}): ExpenseValues {
  return {
    category: "rent",
    amount: 250000,
    date: FROM,
    note: "",
    receiptMediaId: "",
    ...overrides,
  };
}

describe("expenseListQuery", () => {
  it("sends nothing for an empty filter", () => {
    expect(expenseListQuery()).toEqual({});
    expect(
      expenseListQuery({
        from: "",
        to: "   ",
        category: "",
        search: "  ",
      })
    ).toEqual({});
  });

  it("keeps a bare day verbatim instead of re-serialising it", () => {
    expect(expenseListQuery({ from: "2026-12-01" }).from).toBe("2026-12-01");
  });

  it("narrows a picked instant to its local day, so a noon bound cannot cut the day", () => {
    // The Jalali pickers return local noon ISO. A noon `from` read literally
    // would exclude that morning's expenses, so the query sends the day key.
    const localNoon = new Date(2026, 11, 14, 12).toISOString();
    expect(localDayKey(localNoon)).toBe("2026-12-14");
    expect(expenseListQuery({ from: localNoon, to: localNoon })).toEqual({
      from: "2026-12-14",
      to: "2026-12-14",
    });
  });

  it("drops an unparseable date instead of sending a blank key", () => {
    expect(expenseListQuery({ from: "not-a-date" })).toEqual({});
  });

  it("only sends a category the ledger knows", () => {
    expect(expenseListQuery({ category: "rent" }).category).toBe("rent");
    expect(expenseListQuery({ category: "made-up" }).category).toBeUndefined();
  });

  it("trims and caps search at the DTO's 80 characters", () => {
    expect(expenseListQuery({ search: "  قبض  " }).search).toBe("قبض");
    expect(expenseListQuery({ search: "x".repeat(120) }).search).toHaveLength(80);
  });

  it("floors page and clamps limit to the DTO bounds", () => {
    expect(expenseListQuery({ page: 2.9, limit: 500 })).toEqual({
      page: 2,
      limit: 100,
    });
    expect(expenseListQuery({ page: 0, limit: 0 })).toEqual({});
  });
});

describe("isValidExpenseRange", () => {
  it("accepts an open range and an equal day", () => {
    expect(isValidExpenseRange("", "")).toBe(true);
    expect(isValidExpenseRange(FROM, "")).toBe(true);
    expect(isValidExpenseRange("", TO)).toBe(true);
    expect(isValidExpenseRange(FROM, FROM)).toBe(true);
  });

  it("rejects an inverted range and a typed-but-unparseable side", () => {
    expect(isValidExpenseRange(TO, FROM)).toBe(false);
    expect(isValidExpenseRange("garbage", "")).toBe(false);
    expect(isValidExpenseRange("", "garbage")).toBe(false);
  });
});

describe("expense form <-> payload mapping", () => {
  it("maps a row to form values, normalising an unknown category and a null receipt", () => {
    expect(
      expenseToFormValues(
        expense({ category: "legacy", receiptMediaId: null, note: "" })
      )
    ).toEqual({
      category: "other",
      amount: 250000,
      date: FROM,
      note: "",
      receiptMediaId: "",
    });
    expect(
      expenseToFormValues(expense({ receiptMediaId: "media-1" })).receiptMediaId
    ).toBe("media-1");
  });

  it("builds a create body without empty optional fields", () => {
    expect(
      expenseFormToCreatePayload(values({ note: "   ", receiptMediaId: "" }))
    ).toEqual({ category: "rent", amount: 250000, date: FROM });
  });

  it("builds a create body with a trimmed note and the receipt", () => {
    expect(
      expenseFormToCreatePayload(
        values({ note: "  قبض آب ", receiptMediaId: "media-1" })
      )
    ).toEqual({
      category: "rent",
      amount: 250000,
      date: FROM,
      note: "قبض آب",
      receiptMediaId: "media-1",
    });
  });

  it("builds an update body that can clear the note and the receipt", () => {
    expect(
      expenseFormToUpdatePayload("exp-1", values({ note: "", receiptMediaId: "" }))
    ).toEqual({
      id: "exp-1",
      category: "rent",
      amount: 250000,
      date: FROM,
      note: "",
      receiptMediaId: null,
    });
    expect(
      expenseFormToUpdatePayload("exp-1", values({ receiptMediaId: "media-1" }))
        .receiptMediaId
    ).toBe("media-1");
  });

  it("reads the id from either wire spelling", () => {
    expect(expenseId(expense())).toBe("11111111-1111-1111-1111-111111111111");
    expect(expenseId(expense({ _id: "", id: "legacy-id" }))).toBe("legacy-id");
    expect(expenseId(expense({ _id: "", id: undefined }))).toBe("");
  });
});

describe("expense money", () => {
  it("sums only finite positive amounts", () => {
    expect(
      sumExpenseAmounts([
        { amount: 1000 },
        { amount: 2500 },
        { amount: Number.NaN },
        { amount: -50 },
        { amount: undefined },
        {},
      ])
    ).toBe(3500);
    expect(sumExpenseAmounts([])).toBe(0);
  });

  it("keeps a real zero apart from a missing amount", () => {
    expect(formatExpenseAmount(0)).toContain("تومان");
    expect(formatExpenseAmount(0)).not.toBe("—");
    expect(formatExpenseAmount(null)).toBe("—");
    expect(formatExpenseAmount(undefined)).toBe("—");
    expect(formatExpenseAmount("1000")).toBe("—");
  });

  it("formats a Toman amount with Persian digits", () => {
    const formatted = formatExpenseAmount(185000);
    expect(formatted).toContain("تومان");
    expect(formatted).not.toContain("185");
  });
});

describe("expense category labels", () => {
  it("maps every known code and echoes an unknown one", () => {
    for (const option of EXPENSE_FILTER_OPTIONS.slice(1)) {
      expect(expenseCategoryLabel(option.value)).toBe(option.label);
    }
    expect(expenseCategoryLabel("legacy")).toBe("legacy");
  });
});
