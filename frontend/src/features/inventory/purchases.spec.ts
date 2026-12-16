import { describe, expect, it } from "vitest";
import {
  buildCreatePurchaseOrderBody,
  buildReceiveLines,
  buildReceivePurchaseOrderBody,
  newReceiveIdempotencyKey,
  poCanApprove,
  poCanCancel,
  poCanDelete,
  poCanReceive,
  poDraftLineTotal,
  poDraftTotal,
  poIsOpen,
  poLineRemaining,
  poProgress,
  purchaseOrderListParams,
  purchaseOrderStatusLabel,
  purchaseOrderStatusTone,
  type PurchaseOrderLineType,
  type PurchaseOrderType,
} from "./purchases";

/**
 * Purchase-order pins: the lifecycle predicates the buttons read, the money
 * progress, and the exact create/receive bodies (`forbidNonWhitelisted`).
 */

const line = (
  overrides: Partial<PurchaseOrderLineType> = {}
): PurchaseOrderLineType => ({
  id: "l1",
  itemId: "i1",
  itemName: "آرد",
  unit: "kg",
  orderedQty: 10,
  receivedQty: 4,
  remainingQty: 6,
  unitPrice: 1000,
  lineTotal: 10000,
  sortOrder: 0,
  ...overrides,
});

const order = (
  overrides: Partial<PurchaseOrderType> = {}
): PurchaseOrderType => ({
  id: "po1",
  supplierId: "sup1",
  supplierName: "تأمین‌کننده",
  status: "approved",
  notes: "",
  expectedAt: null,
  approvedAt: null,
  receivedAt: null,
  cancelledAt: null,
  cancelReason: "",
  itemCount: 1,
  totalAmount: 10000,
  receivedAmount: 4000,
  items: [line()],
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  ...overrides,
});

describe("status vocabulary", () => {
  it("labels every status", () => {
    expect(purchaseOrderStatusLabel("draft")).toBe("پیش‌نویس");
    expect(purchaseOrderStatusLabel("partially_received")).toBe("دریافت جزئی");
    expect(purchaseOrderStatusLabel("unknown")).toBe("unknown");
  });

  it("maps tones explicitly instead of the generic info fallback", () => {
    expect(purchaseOrderStatusTone("received")).toBe("success");
    expect(purchaseOrderStatusTone("partially_received")).toBe("warning");
    expect(purchaseOrderStatusTone("cancelled")).toBe("danger");
    expect(purchaseOrderStatusTone("approved")).toBe("info");
    expect(purchaseOrderStatusTone("draft")).toBe("neutral");
  });
});

describe("line facts", () => {
  it("computes the remaining quantity and never goes negative", () => {
    expect(poLineRemaining(line())).toBe(6);
    expect(poLineRemaining(line({ orderedQty: 5, receivedQty: 7 }))).toBe(0);
  });

  it("kills float noise on decimal quantities", () => {
    expect(poLineRemaining(line({ orderedQty: 0.3, receivedQty: 0.1 }))).toBe(0.2);
  });

  it("weights progress by money when the order has a price", () => {
    expect(poProgress(order())).toBe(40);
  });

  it("falls back to received lines when every price is zero", () => {
    expect(
      poProgress(
        order({
          totalAmount: 0,
          receivedAmount: 0,
          items: [line({ receivedQty: 10 }), line({ id: "l2" })],
        })
      )
    ).toBe(50);
  });

  it("pins terminal statuses", () => {
    expect(poProgress(order({ status: "received" }))).toBe(100);
    expect(poProgress(order({ status: "cancelled" }))).toBe(0);
  });
});

describe("lifecycle predicates", () => {
  it("only a draft is approvable or deletable", () => {
    expect(poCanApprove("draft")).toBe(true);
    expect(poCanApprove("approved")).toBe(false);
    expect(poCanDelete("draft")).toBe(true);
    expect(poCanDelete("approved")).toBe(false);
  });

  it("approved and partially received orders are receivable", () => {
    expect(poCanReceive("approved")).toBe(true);
    expect(poCanReceive("partially_received")).toBe(true);
    expect(poCanReceive("draft")).toBe(false);
    expect(poCanReceive("received")).toBe(false);
  });

  it("draft and approved orders are cancellable, received is not", () => {
    expect(poCanCancel("draft")).toBe(true);
    expect(poCanCancel("approved")).toBe(true);
    expect(poCanCancel("partially_received")).toBe(false);
  });

  it("open means not terminal", () => {
    expect(poIsOpen("partially_received")).toBe(true);
    expect(poIsOpen("received")).toBe(false);
    expect(poIsOpen("cancelled")).toBe(false);
  });
});

describe("purchaseOrderListParams", () => {
  it("omits empty filters and trims the search", () => {
    expect(
      purchaseOrderListParams({ status: "", search: "  آرد ", page: 1, limit: 10 })
    ).toEqual({
      status: undefined,
      supplierId: undefined,
      search: "آرد",
      page: 1,
      limit: 10,
    });
  });
});

describe("draft totals", () => {
  const rows = [
    { itemId: "i1", qty: "2", unit: "kg", unitPrice: "1500" },
    { itemId: "i2", qty: "۰٫۵", unit: "kg", unitPrice: "2000" },
  ];

  it("multiplies qty by price per line, reading Persian digits", () => {
    expect(poDraftLineTotal(rows[0])).toBe(3000);
    expect(poDraftLineTotal(rows[1])).toBe(1000);
    expect(poDraftTotal(rows)).toBe(4000);
  });

  it("treats an unreadable box as zero, not NaN", () => {
    expect(poDraftTotal([{ itemId: "", qty: "", unit: "", unitPrice: "abc" }])).toBe(0);
  });
});

describe("buildCreatePurchaseOrderBody", () => {
  it("builds the exact DTO and trims notes", () => {
    const result = buildCreatePurchaseOrderBody({
      supplierId: "sup1",
      notes: "  تحویل صبح ",
      lines: [{ itemId: "i1", qty: "2", unit: "kg", unitPrice: "1500" }],
    });
    expect(result.body).toEqual({
      supplierId: "sup1",
      notes: "تحویل صبح",
      items: [{ itemId: "i1", qty: 2, unit: "kg", unitPrice: 1500 }],
    });
    expect(result.generalError).toBeNull();
  });

  it("omits blank notes", () => {
    const result = buildCreatePurchaseOrderBody({
      supplierId: "sup1",
      notes: "   ",
      lines: [{ itemId: "i1", qty: "1", unit: "pcs", unitPrice: "0" }],
    });
    expect(result.body).not.toHaveProperty("notes");
  });

  it("rejects a missing supplier", () => {
    const result = buildCreatePurchaseOrderBody({
      supplierId: "",
      lines: [{ itemId: "i1", qty: "1", unit: "kg", unitPrice: "1" }],
    });
    expect(result.body).toBeNull();
    expect(result.supplierError).toBe("تأمین‌کننده را انتخاب کنید");
  });

  it("reports each bad line by index and builds nothing", () => {
    const result = buildCreatePurchaseOrderBody({
      supplierId: "sup1",
      lines: [
        { itemId: "", qty: "1", unit: "kg", unitPrice: "1" },
        { itemId: "i2", qty: "0", unit: "kg", unitPrice: "1" },
        { itemId: "i3", qty: "1", unit: "", unitPrice: "1" },
        { itemId: "i4", qty: "1", unit: "kg", unitPrice: "-1" },
      ],
    });
    expect(result.body).toBeNull();
    expect(result.lineErrors).toEqual({
      0: "آیتم را انتخاب کنید",
      1: "مقدار باید بزرگ‌تر از صفر باشد",
      2: "واحد را انتخاب کنید",
      3: "قیمت واحد معتبر نیست",
    });
  });

  it("requires at least one line", () => {
    const result = buildCreatePurchaseOrderBody({ supplierId: "s", lines: [] });
    expect(result.body).toBeNull();
    expect(result.generalError).toBe("حداقل یک ردیف کالا اضافه کنید");
  });
});

describe("buildReceiveLines", () => {
  const lines = [line(), line({ id: "l2", orderedQty: 5, receivedQty: 0 })];

  it("skips blank boxes (not part of this delivery)", () => {
    const result = buildReceiveLines(lines, { l1: { qty: "" } });
    expect(result.items).toEqual([]);
    expect(result.generalError).toBe("حداقل مقدار یک ردیف را وارد کنید");
  });

  it("accepts a partial quantity and carries batch and expiry", () => {
    const result = buildReceiveLines(lines, {
      l1: { qty: "2.5", batchNumber: " B-1 ", expiryDate: "2027-01-01" },
    });
    expect(result.lineErrors).toEqual({});
    expect(result.items).toEqual([
      {
        purchaseOrderItemId: "l1",
        qty: 2.5,
        batchNumber: "B-1",
        expiryDate: "2027-01-01",
      },
    ]);
  });

  it("rejects zero, garbage and over-remaining quantities", () => {
    const result = buildReceiveLines(lines, {
      l1: { qty: "0" },
      l2: { qty: "6" },
    });
    expect(result.items).toEqual([]);
    expect(result.lineErrors.l1).toBe("مقدار باید بزرگ‌تر از صفر باشد");
    expect(result.lineErrors.l2).toBe("حداکثر ۵ قابل دریافت است");
    expect(result.generalError).toBe("مقادیر مشخص‌شده را اصلاح کنید");
  });

  it("allows exactly the remaining quantity", () => {
    const result = buildReceiveLines(lines, { l1: { qty: "6" } });
    expect(result.items).toEqual([{ purchaseOrderItemId: "l1", qty: 6 }]);
  });
});

describe("buildReceivePurchaseOrderBody", () => {
  it("keeps the caller's idempotency key verbatim", () => {
    expect(
      buildReceivePurchaseOrderBody({
        purchaseOrderId: "po1",
        idempotencyKey: "key-1",
        items: [{ purchaseOrderItemId: "l1", qty: 2 }],
      })
    ).toEqual({
      purchaseOrderId: "po1",
      idempotencyKey: "key-1",
      items: [{ purchaseOrderItemId: "l1", qty: 2 }],
    });
  });
});

describe("newReceiveIdempotencyKey", () => {
  it("uses a provided uuid verbatim", () => {
    expect(newReceiveIdempotencyKey(1, () => "uuid-1")).toBe("uuid-1");
  });

  it("falls back to distinct timestamp keys without a uuid", () => {
    const saved = globalThis.crypto;
    Object.defineProperty(globalThis, "crypto", {
      value: undefined,
      configurable: true,
    });
    try {
      const a = newReceiveIdempotencyKey(1000);
      const b = newReceiveIdempotencyKey(1000);
      expect(a).toMatch(/^rcv-/);
      expect(a).not.toBe(b);
    } finally {
      Object.defineProperty(globalThis, "crypto", {
        value: saved,
        configurable: true,
      });
    }
  });
});
