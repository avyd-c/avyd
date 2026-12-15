import { describe, expect, it } from "vitest";
import {
  MAX_TIP,
  allocateTenders,
  classifyTenderError,
  classifyVerifyError,
  defaultTenderAmount,
  estimateOrderCharges,
  isRetryableVerifyError,
  isTenderMethod,
  isValidTipInput,
  money,
  orderErrorInput,
  parseMoneyInput,
  parseTip,
  receiptLines,
  stableSubmitKey,
  withoutTenderRow,
  type SubmitKey,
} from "./payment";

/**
 * #312 pins: the split-tender arithmetic, the receipt breakdown, the
 * service/tax/tip preview (the server formula mirrored) and the one-key-per-
 * submit rule. Every rejection is asserted by its Persian message, because the
 * message is what the cashier sees.
 */

describe("money parsing", () => {
  it("coerces to a non-negative integer", () => {
    expect(money(1234.6)).toBe(1235);
    expect(money(-5)).toBe(0);
    expect(money(Number.NaN)).toBe(0);
    expect(money("۲۵۰۰")).toBe(0); // money does not read localised digits
  });

  it("reads Latin, Persian and Arabic-Indic digits with separators", () => {
    expect(parseMoneyInput("1,250")).toBe(1250);
    expect(parseMoneyInput("۱۲۵۰")).toBe(1250);
    expect(parseMoneyInput("١٢٥٠")).toBe(1250);
    expect(parseMoneyInput("  ")).toBeNull();
    expect(parseMoneyInput("abc")).toBeNull();
  });
});

describe("isTenderMethod", () => {
  it("accepts the known methods only", () => {
    expect(isTenderMethod("cash")).toBe(true);
    expect(isTenderMethod("online")).toBe(true);
    expect(isTenderMethod("cheque")).toBe(false);
    expect(isTenderMethod(undefined)).toBe(false);
  });
});

describe("tip", () => {  it("accepts a blank, zero and whole amounts up to the cap", () => {
    expect(isValidTipInput("")).toBe(true);
    expect(isValidTipInput(undefined)).toBe(true);
    expect(isValidTipInput("0")).toBe(true);
    expect(isValidTipInput("۱۵۰۰")).toBe(true);
    expect(isValidTipInput(String(MAX_TIP))).toBe(true);
    expect(isValidTipInput(String(MAX_TIP + 1))).toBe(false);
    expect(isValidTipInput("12.5")).toBe(false);
    expect(isValidTipInput("-1")).toBe(false);
  });

  it("omits a blank or zero tip and rejects an invalid one", () => {
    expect(parseTip("")).toEqual({});
    expect(parseTip("0")).toEqual({});
    expect(parseTip("۲۵۰")).toEqual({ tip: 250 });
    expect(parseTip("1.5").error).toContain("انعام");
    expect(parseTip(String(MAX_TIP + 1)).error).toContain("انعام");
  });
});

describe("allocateTenders", () => {
  it("takes the whole balance as one cash row", () => {
    const res = allocateTenders(
      [{ id: 1, method: "cash", amount: "250000" }],
      250000
    );
    expect(res.ok).toBe(true);
    expect(res.rows).toEqual([{ id: 1, method: "cash", amount: 250000 }]);
    expect(res.allocated).toBe(250000);
    expect(res.remaining).toBe(0);
    expect(res.overpaid).toBe(0);
  });

  it("splits one balance across cash and card, and reports what is left", () => {
    const res = allocateTenders(
      [
        { id: "a", method: "cash", amount: "100000" },
        { id: "b", method: "card", amount: "۱۲۰۰۰۰" },
      ],
      250000
    );
    expect(res.ok).toBe(true);
    expect(res.allocated).toBe(220000);
    expect(res.remaining).toBe(30000);
  });

  it("allows a partial payment", () => {
    const res = allocateTenders(
      [{ id: 1, method: "cash", amount: 100 }],
      250
    );
    expect(res.ok).toBe(true);
    expect(res.remaining).toBe(150);
  });

  it("ignores untouched blank rows", () => {
    const res = allocateTenders(
      [
        { id: 1, method: "cash", amount: "100" },
        { id: 2, method: "card", amount: "" },
      ],
      100
    );
    expect(res.ok).toBe(true);
    expect(res.rows).toHaveLength(1);
  });

  it("refuses an empty form", () => {
    const res = allocateTenders([], 100);
    expect(res.ok).toBe(false);
    expect(res.error).toBe("مبلغ پرداخت را وارد کنید.");
  });

  it("refuses over-tender and reports the excess", () => {
    const res = allocateTenders(
      [
        { id: 1, method: "cash", amount: 150 },
        { id: 2, method: "card", amount: 150 },
      ],
      250
    );
    expect(res.ok).toBe(false);
    expect(res.error).toBe("جمع پرداخت‌ها از مانده بیشتر است.");
    expect(res.overpaid).toBe(50);
    expect(res.remaining).toBe(0);
  });

  it("refuses a row that is not a positive whole amount", () => {
    expect(
      allocateTenders([{ id: 1, method: "cash", amount: "0" }], 100).error
    ).toBe("مبلغ هر پرداخت باید عدد صحیح مثبت باشد.");
    expect(
      allocateTenders([{ id: 1, method: "cash", amount: "-5" }], 100).error
    ).toBe("مبلغ هر پرداخت باید عدد صحیح مثبت باشد.");
    expect(
      allocateTenders([{ id: 1, method: "cash", amount: "1.5" }], 100).error
    ).toBe("مبلغ هر پرداخت باید عدد صحیح مثبت باشد.");
  });

  it("refuses the online method and an unknown one", () => {
    expect(
      allocateTenders([{ id: 1, method: "online", amount: 100 }], 100).error
    ).toBe(
      "پرداخت آنلاین از این فرم ثبت نمی‌شود؛ از دکمهٔ پرداخت آنلاین استفاده کنید."
    );
    expect(
      allocateTenders([{ id: 1, method: "cheque", amount: 100 }], 100).error
    ).toBe("روش پرداخت نامعتبر است.");
  });

  it("refuses rows on an already paid order", () => {
    const res = allocateTenders([{ id: 1, method: "cash", amount: 100 }], 0);
    expect(res.ok).toBe(false);
    expect(res.error).toBe("این سفارش کاملاً پرداخت شده است.");
  });
});

describe("withoutTenderRow", () => {
  it("drops only the tendered row and keeps the order", () => {
    const rows = [{ id: 1 }, { id: 2 }, { id: 3 }];
    expect(withoutTenderRow(rows, 2)).toEqual([{ id: 1 }, { id: 3 }]);
    // An id that is not in the draft changes nothing (a replay of an old row).
    expect(withoutTenderRow(rows, "9")).toEqual(rows);
  });
});

describe("estimateOrderCharges", () => {
  it("mirrors the server formula in basis points", () => {
    const res = estimateOrderCharges({
      net: 100000,
      serviceChargeRate: 1000, // 10%
      taxRate: 900, // 9%
      tip: 5000,
    });
    expect(res).toEqual({
      net: 100000,
      serviceCharge: 10000,
      tax: 9000,
      tip: 5000,
      total: 124000,
    });
  });

  it("rounds half up and never compounds tax on the service charge", () => {
    const res = estimateOrderCharges({
      net: 1235,
      serviceChargeRate: 1000,
      taxRate: 1000,
    });
    // 1235 * 10% = 123.5 → 124 for each, both computed on 1235.
    expect(res.serviceCharge).toBe(124);
    expect(res.tax).toBe(124);
    expect(res.total).toBe(1235 + 124 + 124);
  });

  it("clamps rates to 0..10000 and the tip to the cap", () => {
    expect(
      estimateOrderCharges({ net: 100, serviceChargeRate: 20000 }).serviceCharge
    ).toBe(100);
    expect(
      estimateOrderCharges({ net: 100, serviceChargeRate: -5 }).serviceCharge
    ).toBe(0);
    expect(
      estimateOrderCharges({ net: 0, tip: MAX_TIP + 1 }).tip
    ).toBe(MAX_TIP);
  });
});

describe("receiptLines", () => {
  it("orders the full breakdown", () => {
    const lines = receiptLines({
      subtotal: 100000,
      discount: 5000,
      serviceCharge: 9500,
      tax: 8550,
      tip: 2000,
      total: 115050,
      paidAmount: 50000,
      remaining: 65050,
    });
    expect(lines.map((line) => line.key)).toEqual([
      "subtotal",
      "discount",
      "serviceCharge",
      "tax",
      "tip",
      "total",
      "paidAmount",
      "remaining",
    ]);
    expect(lines.find((line) => line.key === "discount")?.tone).toBe("discount");
    expect(lines.find((line) => line.key === "total")?.amount).toBe(115050);
  });

  it("drops zero-valued extras but keeps subtotal and total", () => {
    const lines = receiptLines({
      subtotal: 0,
      discount: 0,
      serviceCharge: 0,
      tax: 0,
      tip: 0,
      total: 0,
      paidAmount: 0,
      remaining: 0,
    });
    expect(lines.map((line) => line.key)).toEqual(["subtotal", "total"]);
  });

  it("keeps only the fields the payload carries", () => {
    expect(receiptLines({ total: 100 }).map((line) => line.key)).toEqual([
      "total",
    ]);
    expect(
      receiptLines({ total: 100, isPaid: true, paidAmount: 100 }).map(
        (line) => line.key
      )
    ).toEqual(["total", "paidAmount"]);
  });

  it("coerces broken amounts instead of printing them", () => {
    const lines = receiptLines({ total: 100, tip: Number.NaN, tax: -5 });
    expect(lines.map((line) => line.key)).toEqual(["total"]);
  });

  it("never shows a remaining line on a paid order", () => {
    const lines = receiptLines({
      total: 100,
      paidAmount: 100,
      remaining: 100, // stale snapshot: isPaid wins
      isPaid: true,
    });
    expect(lines.map((line) => line.key)).toEqual(["total", "paidAmount"]);
  });
});

describe("orderErrorInput", () => {
  it("reads a bare envelope", () => {
    expect(
      orderErrorInput({
        statusCode: 400,
        message: "مبلغ نامعتبر",
        errors: [{ field: "amount", code: "order.tender_amount_invalid", message: "x" }],
      })
    ).toEqual({
      status: 400,
      code: "order.tender_amount_invalid",
      message: "مبلغ نامعتبر",
    });
  });

  it("reads an axios error around the envelope", () => {
    expect(
      orderErrorInput({
        message: "Request failed",
        response: {
          status: 502,
          data: { statusCode: 502, message: "درگاه پاسخ نداد" },
        },
      })
    ).toEqual({ status: 502, message: "درگاه پاسخ نداد" });
  });

  it("reads a string and tolerates nothing at all", () => {
    expect(orderErrorInput("خطا")).toEqual({ message: "خطا" });
    expect(orderErrorInput(undefined)).toEqual({});
    expect(orderErrorInput(new Error("boom"))).toEqual({ message: "boom" });
  });
});

describe("classifyTenderError", () => {
  it("puts the session and throttling first", () => {
    expect(classifyTenderError({ status: 401 })).toBe("auth");
    expect(classifyTenderError({ status: 403 })).toBe("auth");
    expect(classifyTenderError({ status: 429 })).toBe("throttled");
    expect(classifyTenderError({})).toBe("transient");
    expect(classifyTenderError({ status: 502 })).toBe("transient");
  });

  it("maps the known codes", () => {
    expect(
      classifyTenderError({ status: 400, code: "order.tender_amount_invalid" })
    ).toBe("amount-invalid");
    expect(
      classifyTenderError({ status: 400, code: "order.tender_already_paid" })
    ).toBe("already-paid");
    expect(
      classifyTenderError({ status: 400, code: "order.tender_order_cancelled" })
    ).toBe("cancelled");
    expect(
      classifyTenderError({ status: 409, code: "order.tender_idempotency_conflict" })
    ).toBe("idempotency-conflict");
    expect(classifyTenderError({ status: 404 })).toBe("not-found");
  });

  it("falls back to the Persian wording, then to rejected", () => {
    expect(
      classifyTenderError({ status: 400, message: "این سفارش کاملاً پرداخت شده است." })
    ).toBe("already-paid");
    expect(
      classifyTenderError({ status: 400, message: "مبلغ بیشتر از مانده است." })
    ).toBe("amount-invalid");
    expect(classifyTenderError({ status: 400, message: "چیز دیگری" })).toBe(
      "rejected"
    );
  });

  // Verbatim from backend/src/i18n/fa/order.json: the envelope delivers these
  // translated strings, so they are what the classifier actually sees.
  it("reads the real fa catalog wording", () => {
    expect(
      classifyTenderError({
        message: "این کلید پرداخت قبلاً با مبلغ یا روش دیگری ثبت شده است.",
      })
    ).toBe("idempotency-conflict");
    expect(
      classifyTenderError({
        message: "این سفارش قبلاً به‌طور کامل پرداخت شده است.",
      })
    ).toBe("already-paid");
    expect(
      classifyTenderError({
        message:
          "مبلغ پرداخت باید عددی صحیح و مثبت و حداکثر برابر ماندهٔ قابل پرداخت باشد.",
      })
    ).toBe("amount-invalid");
    expect(
      classifyTenderError({
        message: "این سفارش لغو شده است و پرداخت آن ثبت نمی‌شود.",
      })
    ).toBe("cancelled");
    expect(
      classifyTenderError({
        message: "پرداخت نسیه فقط برای سفارش اعتباری دارای بدهی ثبت می‌شود.",
      })
    ).toBe("credit-unavailable");
    expect(
      classifyTenderError({
        message: "پرداخت آنلاین فقط پس از تأیید درگاه ثبت می‌شود.",
      })
    ).toBe("online-requires-verification");
  });
});

describe("classifyVerifyError", () => {
  it("maps the payment state machine codes", () => {
    expect(
      classifyVerifyError({ status: 404, code: "order.payment_not_found" })
    ).toBe("not-found");
    expect(
      classifyVerifyError({ status: 409, code: "order.payment_not_pending" })
    ).toBe("not-pending");
    expect(
      classifyVerifyError({ status: 409, code: "order.payment_amount_changed" })
    ).toBe("amount-changed");
    expect(
      classifyVerifyError({ status: 409, code: "order.payment_pending" })
    ).toBe("payment-pending");
    expect(
      classifyVerifyError({ status: 502, code: "order.payment_verify_failed" })
    ).toBe("gateway-failed");
    expect(
      classifyVerifyError({
        status: 503,
        code: "order.payment_gateway_not_configured",
      })
    ).toBe("gateway-not-configured");
  });

  it("keeps auth and throttling above any code", () => {
    expect(classifyVerifyError({ status: 401, code: "order.payment_pending" })).toBe(
      "auth"
    );
    expect(classifyVerifyError({ status: 429 })).toBe("throttled");
  });

  it("falls back to transient / rejected", () => {
    expect(classifyVerifyError({})).toBe("transient");
    expect(classifyVerifyError({ status: 504 })).toBe("transient");
    expect(classifyVerifyError({ status: 400, message: "درگاه خطا داد" })).toBe(
      "gateway-failed"
    );
    expect(classifyVerifyError({ status: 400, message: "چیز دیگری" })).toBe(
      "rejected"
    );
  });

  // Verbatim from backend/src/i18n/fa/order.json.
  it("reads the real fa catalog wording", () => {
    expect(
      classifyVerifyError({
        message: "این پرداخت قابل تأیید نیست. لطفاً پرداخت تازه‌ای را آغاز کنید.",
      })
    ).toBe("not-pending");
    expect(
      classifyVerifyError({
        message: "امکان تأیید پرداخت وجود ندارد. لطفاً دوباره تلاش کنید.",
      })
    ).toBe("gateway-failed");
    expect(
      classifyVerifyError({
        message: "درگاه پرداخت در این محیط پیکربندی نشده است.",
      })
    ).toBe("gateway-not-configured");
    expect(
      classifyVerifyError({
        message:
          "یک درخواست پرداخت برای این سفارش در جریان است. لطفاً دوباره تلاش کنید.",
      })
    ).toBe("payment-pending");
    expect(
      classifyVerifyError({
        message:
          "مبلغ قابل پرداخت سفارش تغییر کرده است و پرداخت آنلاین ثبت نشد. لطفاً وضعیت سفارش را بررسی کنید.",
      })
    ).toBe("amount-changed");
    expect(
      classifyVerifyError({ message: "پرداخت آنلاین مورد نظر یافت نشد." })
    ).toBe("not-found");
  });

  it("decides whether a retry can help", () => {
    expect(isRetryableVerifyError("gateway-failed")).toBe(true);
    expect(isRetryableVerifyError("transient")).toBe(true);
    expect(isRetryableVerifyError("throttled")).toBe(true);
    expect(isRetryableVerifyError("payment-pending")).toBe(true);
    expect(isRetryableVerifyError("not-pending")).toBe(false);
    expect(isRetryableVerifyError("amount-changed")).toBe(false);
    expect(isRetryableVerifyError("cancelled")).toBe(false);
    expect(isRetryableVerifyError("not-found")).toBe(false);
    expect(isRetryableVerifyError("gateway-not-configured")).toBe(false);
  });
});

describe("stableSubmitKey", () => {
  it("reuses the key while the fingerprint is unchanged", () => {
    const first = stableSubmitKey(null, "order|card|100", () => "key-1");
    expect(first).toEqual({ key: "key-1", fingerprint: "order|card|100" });
    const retry = stableSubmitKey(first, "order|card|100", () => "key-2");
    expect(retry.key).toBe("key-1");
  });

  it("mints a new key when the body changed", () => {
    const first: SubmitKey = { key: "key-1", fingerprint: "order|card|100" };
    const changed = stableSubmitKey(first, "order|card|200", () => "key-2");
    expect(changed.key).toBe("key-2");
    expect(changed.fingerprint).toBe("order|card|200");
  });

  it("ignores an empty stored key", () => {
    const empty: SubmitKey = { key: "  ", fingerprint: "same" };
    expect(stableSubmitKey(empty, "same", () => "key-2").key).toBe("key-2");
  });
});

describe("defaultTenderAmount", () => {
  it("defaults to the remaining balance and blanks a paid order", () => {
    expect(defaultTenderAmount(250000)).toBe("250000");
    expect(defaultTenderAmount(0)).toBe("");
    expect(defaultTenderAmount(-5)).toBe("");
  });
});
