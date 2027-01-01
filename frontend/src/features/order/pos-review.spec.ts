import { describe, it, expect } from "vitest";
import {
  ACTIVE_ORDER_STATUSES,
  FINANCIAL_STATUS_FA,
  canTenderCredit,
  catalogCategories,
  creditDebtView,
  filterCatalogItems,
  financialStatusOf,
  firstPosFieldError,
  posCartCountLabel,
  posRegisterView,
  scopeListParams,
  tenderSplit,
  validatePosReview,
  type PosReviewDraft,
} from "./pos-review";
import { formatNumber } from "@/libs/price";

const validDraft: PosReviewDraft = {
  orderType: "takeaway",
  table: "",
  paymentMethod: "cash",
  isEmployee: false,
  customerPhone: "",
};

describe("ACTIVE_ORDER_STATUSES / scopeListParams", () => {
  it("pins the active statuses in order", () => {
    expect([...ACTIVE_ORDER_STATUSES]).toEqual([
      "pending",
      "confirmed",
      "preparing",
      "ready",
      "served",
    ]);
  });

  it("active returns a fresh copy on every call", () => {
    const now = new Date(2026, 0, 15, 14, 30);
    const first = scopeListParams("active", now);
    expect(first.statuses).toEqual([...ACTIVE_ORDER_STATUSES]);

    first.statuses?.push("completed");
    const second = scopeListParams("active", now);
    expect(second.statuses).toEqual([...ACTIVE_ORDER_STATUSES]);
    expect([...ACTIVE_ORDER_STATUSES]).not.toContain("completed");
  });

  it("today bounds the local calendar day", () => {
    const now = new Date(2026, 0, 15, 14, 30, 45, 123);
    const params = scopeListParams("today", now);
    expect(params.from).toBe(new Date(2026, 0, 15, 0, 0, 0, 0).toISOString());
    expect(params.to).toBe(
      new Date(2026, 0, 15, 23, 59, 59, 999).toISOString()
    );
    expect(params.statuses).toBeUndefined();

    const from = new Date(params.from as string);
    const to = new Date(params.to as string);
    expect(from.getTime()).toBeLessThanOrEqual(to.getTime());
    for (const bound of [from, to]) {
      expect(bound.getFullYear()).toBe(now.getFullYear());
      expect(bound.getMonth()).toBe(now.getMonth());
      expect(bound.getDate()).toBe(now.getDate());
    }
    expect(from.getHours()).toBe(0);
    expect(to.getHours()).toBe(23);
    expect(to.getMinutes()).toBe(59);
    expect(to.getSeconds()).toBe(59);
    expect(to.getMilliseconds()).toBe(999);
  });

  it("all sends no scope params", () => {
    const params = scopeListParams("all", new Date(2026, 0, 15, 14, 30));
    expect(params).toEqual({});
    expect(Object.keys(params)).toHaveLength(0);
  });
});

describe("validatePosReview", () => {
  it("accepts a valid owner takeaway draft", () => {
    expect(validatePosReview(validDraft)).toEqual({});
  });

  it("requires an order type", () => {
    expect(validatePosReview({ ...validDraft, orderType: "  " })).toEqual({
      orderType: "نوع سفارش را انتخاب کن.",
    });
  });

  it("requires a table for dine-in", () => {
    expect(
      validatePosReview({ ...validDraft, orderType: "dine_in", table: " " })
    ).toEqual({ table: "برای سفارش حضوری شماره میز الزامی است." });
  });

  it("accepts dine-in with a table", () => {
    expect(
      validatePosReview({ ...validDraft, orderType: "dine_in", table: "۳" })
    ).toEqual({});
  });

  it("never requires a table for non-dine-in types", () => {
    const errors = validatePosReview({
      ...validDraft,
      orderType: "takeaway",
      table: "",
    });
    expect(errors).toEqual({});
    expect(errors).not.toHaveProperty("table");
  });

  it("requires a payment method for employees only", () => {
    expect(
      validatePosReview({
        ...validDraft,
        isEmployee: true,
        paymentMethod: "",
      })
    ).toEqual({ paymentMethod: "روش پرداخت را انتخاب کن." });

    expect(
      validatePosReview({
        ...validDraft,
        isEmployee: false,
        paymentMethod: "",
      })
    ).toEqual({});
  });

  it("requires a phone for credit sales", () => {
    expect(
      validatePosReview({
        ...validDraft,
        paymentMethod: "credit",
        customerPhone: "   ",
      })
    ).toEqual({ customerPhone: "برای فروش اعتباری شماره تلفن الزامی است." });
  });

  it("rejects a short credit phone", () => {
    expect(
      validatePosReview({
        ...validDraft,
        paymentMethod: "credit",
        customerPhone: "0912345678",
      })
    ).toEqual({
      customerPhone: "شماره تلفن معتبر نیست؛ مثل ۰۹۱۲۳۴۵۶۷۸۹ وارد کنید.",
    });
  });

  it("rejects a credit phone that does not start with 09", () => {
    expect(
      validatePosReview({
        ...validDraft,
        paymentMethod: "credit",
        customerPhone: "08123456789",
      })
    ).toEqual({
      customerPhone: "شماره تلفن معتبر نیست؛ مثل ۰۹۱۲۳۴۵۶۷۸۹ وارد کنید.",
    });
  });

  it("accepts a valid credit phone typed with Persian digits", () => {
    expect(
      validatePosReview({
        ...validDraft,
        paymentMethod: "credit",
        customerPhone: "۰۹۱۲۳۴۵۶۷۸۹",
      })
    ).toEqual({});
  });

  it("accepts a valid credit phone with separators", () => {
    expect(
      validatePosReview({
        ...validDraft,
        paymentMethod: "credit",
        customerPhone: "0912 345 6789",
      })
    ).toEqual({});
  });

  it("does not validate the phone for non-credit methods", () => {
    expect(
      validatePosReview({
        ...validDraft,
        paymentMethod: "cash",
        customerPhone: "bad",
      })
    ).toEqual({});
  });

  it("passes a tip error through verbatim", () => {
    expect(
      validatePosReview({
        ...validDraft,
        tipError: "مبلغ انعام معتبر نیست.",
      })
    ).toEqual({ tip: "مبلغ انعام معتبر نیست." });
  });
});

describe("firstPosFieldError", () => {
  it("returns undefined when there are no errors", () => {
    expect(firstPosFieldError({})).toBeUndefined();
  });

  it("follows the fixed field order", () => {
    const all = {
      orderType: "a",
      table: "b",
      paymentMethod: "c",
      customerPhone: "d",
      tip: "e",
    };
    expect(firstPosFieldError(all)).toBe("orderType");
    expect(firstPosFieldError({ ...all, orderType: undefined })).toBe("table");
    expect(
      firstPosFieldError({ ...all, orderType: undefined, table: undefined })
    ).toBe("paymentMethod");
    expect(
      firstPosFieldError({
        ...all,
        orderType: undefined,
        table: undefined,
        paymentMethod: undefined,
      })
    ).toBe("customerPhone");
    expect(firstPosFieldError({ tip: "e" })).toBe("tip");
  });
});

describe("financialStatusOf", () => {
  it("isPaid wins over a stale remaining balance", () => {
    expect(financialStatusOf({ isPaid: true, remaining: 500 })).toBe("paid");
  });

  it("zero remaining is paid", () => {
    expect(financialStatusOf({ remaining: 0 })).toBe("paid");
    expect(financialStatusOf({ remaining: 0, paidAmount: 0 })).toBe("paid");
  });

  it("is partial when something was paid and something remains", () => {
    expect(financialStatusOf({ remaining: 500, paidAmount: 200 })).toBe(
      "partial"
    );
  });

  it("is unpaid when nothing was paid and something remains", () => {
    expect(financialStatusOf({ remaining: 500, paidAmount: 0 })).toBe(
      "unpaid"
    );
  });

  it("is unknown when remaining exists without a paid amount", () => {
    expect(financialStatusOf({ remaining: 500 })).toBe("unknown");
  });

  it("is unknown with no payment fields at all", () => {
    expect(financialStatusOf({})).toBe("unknown");
    expect(financialStatusOf({ paidAmount: 200 })).toBe("unknown");
  });

  it("pins the Persian labels", () => {
    expect(FINANCIAL_STATUS_FA).toEqual({
      paid: "ماندهٔ سفارش صفر",
      partial: "پرداخت جزئی",
      unpaid: "پرداخت‌نشده",
      unknown: "وضعیت پرداخت نامشخص",
    });
  });
});

describe("tenderSplit", () => {
  it("sums cash/card tender into received and credit separately", () => {
    expect(
      tenderSplit([
        { method: "cash", amount: 100 },
        { method: "card", amount: 50 },
        { method: "credit", amount: 30 },
      ])
    ).toEqual({ receivedCashCard: 150, creditRecorded: 30 });
  });

  it("ignores unknown methods", () => {
    expect(
      tenderSplit([
        { method: "online", amount: 999 },
        { method: "cash", amount: 10 },
      ])
    ).toEqual({ receivedCashCard: 10, creditRecorded: 0 });
  });

  it("treats missing tenders as zero", () => {
    expect(tenderSplit(undefined)).toEqual({
      receivedCashCard: 0,
      creditRecorded: 0,
    });
    expect(tenderSplit(null)).toEqual({
      receivedCashCard: 0,
      creditRecorded: 0,
    });
  });

  it("coerces negative and non-finite amounts to zero", () => {
    expect(
      tenderSplit([
        { method: "cash", amount: -50 },
        { method: "card", amount: Number.NaN },
        { method: "credit", amount: Number.POSITIVE_INFINITY },
        { method: "credit", amount: 20 },
      ])
    ).toEqual({ receivedCashCard: 0, creditRecorded: 20 });
  });
});

describe("creditDebtView", () => {
  it("prefers the server debt remaining over the derived value", () => {
    expect(
      creditDebtView({
        paymentMethod: "credit",
        total: 1000,
        tenders: [
          { method: "cash", amount: 200 },
          { method: "credit", amount: 300 },
        ],
        debt: { total: 1000, paid: 300, remaining: 700 },
      })
    ).toEqual({ hasCredit: true, outstanding: 700, creditRecorded: 300 });
  });

  it("derives the outstanding from the total minus cash/card for locked credit", () => {
    expect(
      creditDebtView({
        paymentMethod: "credit",
        total: 1000,
        tenders: [
          { method: "cash", amount: 200 },
          { method: "card", amount: 100 },
        ],
        debt: null,
      })
    ).toEqual({ hasCredit: true, outstanding: 700, creditRecorded: 0 });
  });

  it("floors the derived outstanding at zero", () => {
    expect(
      creditDebtView({
        paymentMethod: "credit",
        total: 100,
        tenders: [{ method: "cash", amount: 200 }],
      })
    ).toEqual({ hasCredit: true, outstanding: 0, creditRecorded: 0 });
  });

  it("floors a negative server remaining at zero", () => {
    expect(
      creditDebtView({
        debt: { total: 100, paid: 100, remaining: -10 },
      })
    ).toEqual({ hasCredit: true, outstanding: 0, creditRecorded: 0 });
  });

  it("has no credit for a non-credit order without tenders", () => {
    const view = creditDebtView({
      paymentMethod: "cash",
      total: 1000,
      tenders: [],
      debt: null,
    });
    expect(view.hasCredit).toBe(false);
    expect(view.outstanding).toBeUndefined();
    expect(view.creditRecorded).toBe(0);
  });

  it("records credit tenders even without a locked credit method", () => {
    expect(
      creditDebtView({
        paymentMethod: "cash",
        total: 1000,
        tenders: [{ method: "credit", amount: 50 }],
      })
    ).toEqual({ hasCredit: true, creditRecorded: 50 });
  });

  it("treats a debt row alone as credit", () => {
    expect(
      creditDebtView({
        debt: { total: 500, paid: 100, remaining: 400 },
      })
    ).toEqual({ hasCredit: true, outstanding: 400, creditRecorded: 0 });
  });
});

describe("canTenderCredit", () => {
  it("covers the full matrix", () => {
    expect(canTenderCredit(null)).toBe(false);
    expect(canTenderCredit(undefined)).toBe(false);
    expect(canTenderCredit({})).toBe(false);
    expect(canTenderCredit({ paymentMethod: "credit" })).toBe(true);
    expect(canTenderCredit({ paymentMethod: "cash" })).toBe(false);
    expect(
      canTenderCredit({
        debt: { total: 1, paid: 0, remaining: 1 },
      })
    ).toBe(true);
    expect(canTenderCredit({ paymentMethod: "cash", debt: {} })).toBe(true);
    expect(canTenderCredit({ paymentMethod: "cash", debt: null })).toBe(
      false
    );
  });
});

describe("catalogCategories / filterCatalogItems", () => {
  const items = [
    { name: "قهوه لاته", categoryName: "نوشیدنی" },
    // "کیک شکلاتی" with Persian ک/ی; queried below with Arabic ك/ي.
    { name: "کیک شکلاتی", categoryName: "دسر" },
    { name: "پیتزا 2 نفره", categoryName: "غذا" },
    { name: "ماست یونانی", categoryName: "غذا" },
    { name: `نیم${"\u200c"}فاصله`, categoryName: "غذا" },
    { name: "قهوه تلخ", categoryName: "نوشیدنی" },
  ];

  it("lists categories uniquely in first-seen order", () => {
    expect(catalogCategories(items)).toEqual(["نوشیدنی", "دسر", "غذا"]);
    expect(catalogCategories([])).toEqual([]);
  });

  it("empty query and empty category return everything", () => {
    expect(filterCatalogItems(items, "", "")).toEqual(items);
  });

  it("filters by exact category", () => {
    expect(
      filterCatalogItems(items, "", "نوشیدنی").map((i) => i.name)
    ).toEqual(["قهوه لاته", "قهوه تلخ"]);
    expect(filterCatalogItems(items, "", "ناموجود")).toEqual([]);
  });

  it("matches Arabic ي/ك queries against Persian names", () => {
    // Arabic yeh/kaf query for «کیک» / «یونانی».
    expect(
      filterCatalogItems(items, "\u0643\u064a\u0643", "").map((i) => i.name)
    ).toEqual(["کیک شکلاتی"]);
    expect(
      filterCatalogItems(items, "\u064a\u0648\u0646\u0627\u0646\u064a", "").map(
        (i) => i.name
      )
    ).toEqual(["ماست یونانی"]);
  });

  it("matches a Persian-digit query against a Latin-digit name", () => {
    expect(filterCatalogItems(items, "۲", "").map((i) => i.name)).toEqual([
      "پیتزا 2 نفره",
    ]);
  });

  it("matches across the zero-width non-joiner", () => {
    expect(filterCatalogItems(items, "نیم فاصله", "").map((i) => i.name)).toEqual([
      `نیم${"\u200c"}فاصله`,
    ]);
  });

  it("combines category and query", () => {
    expect(
      filterCatalogItems(items, "قهوه", "نوشیدنی").map((i) => i.name)
    ).toEqual(["قهوه لاته", "قهوه تلخ"]);
    expect(filterCatalogItems(items, "قهوه", "غذا")).toEqual([]);
  });
});

describe("posCartCountLabel", () => {
  it("shows only the line count when items equal lines", () => {
    expect(posCartCountLabel({ itemCount: 2, lineCount: 2 })).toBe("۲ قلم");
  });

  it("shows both counts when they differ", () => {
    expect(posCartCountLabel({ itemCount: 5, lineCount: 3 })).toBe(
      "۵ عدد · ۳ قلم"
    );
    expect(posCartCountLabel({ itemCount: 1200, lineCount: 12 })).toBe(
      `${formatNumber(1200)} عدد · ${formatNumber(12)} قلم`
    );
  });
});

describe("posRegisterView", () => {
  it("employee with an open shift is employee-open without a hint", () => {
    const view = posRegisterView({
      isEmployee: true,
      hasOpenShift: true,
      registersCount: 0,
    });
    expect(view).toEqual({ kind: "employee-open" });
    expect(view.hint).toBeUndefined();
  });

  it("employee without an open shift is blocked, register count aside", () => {
    const view = posRegisterView({
      isEmployee: true,
      hasOpenShift: false,
      pickedRegisterName: "صندوق یک",
      openShiftRegisterName: "صندوق شیفت",
      registersCount: 3,
    });
    expect(view).toEqual({ kind: "employee-blocked" });
    expect(view.hint).toBeUndefined();
  });

  it("owner-picked wins over the server-assigned shift register", () => {
    const view = posRegisterView({
      isEmployee: false,
      hasOpenShift: true,
      openShiftRegisterName: "صندوق شیفت",
      pickedRegisterName: "صندوق یک",
      registersCount: 3,
    });
    expect(view).toEqual({ kind: "owner-picked" });
    expect(view.hint).toBeUndefined();
  });

  it("owner without a pick follows the open shift register", () => {
    expect(
      posRegisterView({
        isEmployee: false,
        hasOpenShift: true,
        openShiftRegisterName: "صندوق شیفت",
        pickedRegisterName: null,
        registersCount: 3,
      })
    ).toEqual({
      kind: "owner-server-assigned",
      hint: "اگر صندوقی انتخاب نکنید، سفارش به صندوق شیفت جاری نسبت داده می‌شود.",
    });
  });

  it("owner without a pick or shift follows the active register", () => {
    expect(
      posRegisterView({
        isEmployee: false,
        hasOpenShift: false,
        openShiftRegisterName: null,
        pickedRegisterName: null,
        registersCount: 2,
      })
    ).toEqual({
      kind: "owner-server-assigned",
      hint: "اگر صندوقی انتخاب نکنید، سفارش به صندوق فعال کسب‌وکار نسبت داده می‌شود.",
    });
  });

  it("owner with no registers at all is unlinked", () => {
    expect(
      posRegisterView({
        isEmployee: false,
        hasOpenShift: false,
        registersCount: 0,
      })
    ).toEqual({
      kind: "owner-unlinked",
      hint: "صندوقی ثبت نشده است؛ سفارش بدون تخصیص به صندوق ثبت می‌شود.",
    });
  });
});
