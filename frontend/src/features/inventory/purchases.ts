import type { DsTone } from "@/libs/ds";
import { formatNumber } from "@/libs/price";
import { parseQtyInput, roundQty } from "./stock";

/**
 * Purchase-order helpers (#204): wire types, lifecycle labels/tones, totals
 * and the exact bodies for create and receive. Pure, so vitest covers them in
 * Node; the store slice imports the types from here.
 */

export type PurchaseOrderStatus =
  | "draft"
  | "approved"
  | "partially_received"
  | "received"
  | "cancelled";

/** One ordered line on the wire, with what is still open. */
export interface PurchaseOrderLineType {
  id: string;
  itemId: string;
  itemName: string;
  unit: string;
  orderedQty: number;
  receivedQty: number;
  remainingQty: number;
  unitPrice: number;
  lineTotal: number;
  sortOrder: number;
}

/** One purchase order on the wire (`GET /purchase-order`). */
export interface PurchaseOrderType {
  id: string;
  supplierId: string | null;
  supplierName: string;
  status: PurchaseOrderStatus;
  notes: string;
  expectedAt: string | null;
  approvedAt: string | null;
  receivedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string;
  itemCount: number;
  totalAmount: number;
  receivedAmount: number;
  items: PurchaseOrderLineType[];
  createdAt: string;
  updatedAt: string;
}

export interface PurchaseOrderReceiptLineType {
  purchaseOrderItemId: string;
  itemId: string;
  qty: number;
  batchId: string;
  transactionId: string;
}

export interface PurchaseOrderReceiptType {
  id: string;
  idempotencyKey: string;
  receivedAt: string;
  lines: PurchaseOrderReceiptLineType[];
}

/** `POST /purchase-order/receive` answer: the order, the receipt, replay flag. */
export interface ReceivePurchaseOrderResultType {
  purchaseOrder: PurchaseOrderType;
  receipt: PurchaseOrderReceiptType;
  replayed: boolean;
}

export const PURCHASE_ORDER_STATUS_OPTIONS: {
  id: PurchaseOrderStatus;
  label: string;
}[] = [
  { id: "draft", label: "پیش‌نویس" },
  { id: "approved", label: "تأییدشده" },
  { id: "partially_received", label: "دریافت جزئی" },
  { id: "received", label: "دریافت کامل" },
  { id: "cancelled", label: "لغوشده" },
];

export function purchaseOrderStatusLabel(status: string): string {
  return (
    PURCHASE_ORDER_STATUS_OPTIONS.find((s) => s.id === status)?.label ?? status
  );
}

/** Explicit vocabulary map; the generic `dsToneFromStatus` would say `info`. */
export function purchaseOrderStatusTone(status: string): DsTone {
  switch (status) {
    case "received":
      return "success";
    case "partially_received":
      return "warning";
    case "cancelled":
      return "danger";
    case "approved":
      return "info";
    default:
      return "neutral";
  }
}

/** What is still open on one line (never negative after an oversell guard). */
export function poLineRemaining(line: PurchaseOrderLineType): number {
  return Math.max(0, roundQty(line.orderedQty - line.receivedQty));
}

/**
 * How much of the order has arrived, 0-100. Quantities of different lines are
 * in different units, so the ratio is weighted by money whenever the order has
 * a price; a zero-priced order falls back to fully received lines over lines.
 */
export function poProgress(order: PurchaseOrderType): number {
  if (order.status === "received") return 100;
  if (order.status === "cancelled") return 0;
  if (order.totalAmount > 0) {
    return clampPercent((order.receivedAmount / order.totalAmount) * 100);
  }
  if (order.items.length === 0) return 0;
  const done = order.items.filter((line) => poLineRemaining(line) === 0).length;
  return clampPercent((done / order.items.length) * 100);
}

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, Math.round(value)));
}

export function poCanApprove(status: string): boolean {
  return status === "draft";
}

export function poCanReceive(status: string): boolean {
  return status === "approved" || status === "partially_received";
}

export function poCanCancel(status: string): boolean {
  return status === "draft" || status === "approved";
}

export function poCanDelete(status: string): boolean {
  return status === "draft";
}

export function poIsOpen(status: string): boolean {
  return status !== "received" && status !== "cancelled";
}

export interface PurchaseOrderListParams {
  status?: PurchaseOrderStatus;
  supplierId?: string;
  search?: string;
  page?: number;
  limit?: number;
}

export function purchaseOrderListParams(input: {
  status?: PurchaseOrderStatus | "";
  supplierId?: string;
  search?: string;
  page?: number;
  limit?: number;
}): PurchaseOrderListParams {
  const search = input.search?.trim();
  return {
    status: input.status || undefined,
    supplierId: input.supplierId || undefined,
    search: search || undefined,
    page: input.page,
    limit: input.limit,
  };
}

// ------------------------------------------------------------------- create

/** One editable line of the create form; numbers stay strings until submit. */
export interface PurchaseOrderDraftLine {
  itemId: string;
  qty: string;
  unit: string;
  unitPrice: string;
}

export interface CreatePurchaseOrderLineBody {
  itemId: string;
  qty: number;
  unit: string;
  unitPrice: number;
}

export interface CreatePurchaseOrderBody {
  supplierId: string;
  items: CreatePurchaseOrderLineBody[];
  notes?: string;
}

/** Client-side preview of one line, in the line's unit. */
export function poDraftLineTotal(line: PurchaseOrderDraftLine): number {
  const qty = parseQtyInput(line.qty) ?? 0;
  const price = parseQtyInput(line.unitPrice) ?? 0;
  return roundQty(qty * price);
}

/** Client-side preview of the whole draft order. */
export function poDraftTotal(lines: PurchaseOrderDraftLine[]): number {
  return roundQty(
    lines.reduce((sum, line) => sum + poDraftLineTotal(line), 0)
  );
}

export interface BuiltCreatePurchaseOrder {
  body: CreatePurchaseOrderBody | null;
  /** Persian messages keyed by draft-line index (0-based). */
  lineErrors: Record<number, string>;
  supplierError: string | null;
  generalError: string | null;
}

/**
 * Exact `POST /purchase-order/create` body. Validates the same rules the DTO
 * enforces (supplier required, at least one line, qty > 0, unit, price >= 0)
 * so a bad draft never reaches the API as a 400.
 */
export function buildCreatePurchaseOrderBody(input: {
  supplierId: string;
  notes?: string;
  lines: PurchaseOrderDraftLine[];
}): BuiltCreatePurchaseOrder {
  const lineErrors: Record<number, string> = {};
  const items: CreatePurchaseOrderLineBody[] = [];

  input.lines.forEach((line, index) => {
    const qty = parseQtyInput(line.qty);
    const unitPrice = parseQtyInput(line.unitPrice);
    if (!line.itemId) {
      lineErrors[index] = "آیتم را انتخاب کنید";
      return;
    }
    if (qty === null || qty <= 0) {
      lineErrors[index] = "مقدار باید بزرگ‌تر از صفر باشد";
      return;
    }
    if (!line.unit) {
      lineErrors[index] = "واحد را انتخاب کنید";
      return;
    }
    if (unitPrice === null || unitPrice < 0) {
      lineErrors[index] = "قیمت واحد معتبر نیست";
      return;
    }
    items.push({ itemId: line.itemId, qty, unit: line.unit, unitPrice });
  });

  const supplierError = input.supplierId ? null : "تأمین‌کننده را انتخاب کنید";
  const generalError =
    input.lines.length === 0
      ? "حداقل یک ردیف کالا اضافه کنید"
      : Object.keys(lineErrors).length > 0
        ? "ردیف‌های مشخص‌شده را اصلاح کنید"
        : null;

  if (supplierError || generalError) {
    return { body: null, lineErrors, supplierError, generalError };
  }

  const body: CreatePurchaseOrderBody = {
    supplierId: input.supplierId,
    items,
  };
  const notes = input.notes?.trim();
  if (notes) body.notes = notes;
  return { body, lineErrors, supplierError: null, generalError: null };
}

// ------------------------------------------------------------------ receive

/** What the receive form holds for one line; qty stays a string while typing. */
export interface ReceiveDraftLine {
  qty: string;
  batchNumber?: string;
  expiryDate?: string;
}

export interface ReceivePurchaseOrderLineBody {
  purchaseOrderItemId: string;
  qty: number;
  expiryDate?: string;
  batchNumber?: string;
}

export interface ReceivePurchaseOrderBody {
  purchaseOrderId: string;
  idempotencyKey: string;
  items: ReceivePurchaseOrderLineBody[];
}

export interface BuiltReceivePurchaseOrder {
  items: ReceivePurchaseOrderLineBody[];
  /** Persian messages keyed by purchase-order line id. */
  lineErrors: Record<string, string>;
  generalError: string | null;
}

/**
 * Validates the delivery form against what is still open: a blank box means
 * "not in this delivery", a zero or a quantity over the remaining amount is an
 * error, and only valid lines enter the body.
 */
export function buildReceiveLines(
  lines: PurchaseOrderLineType[],
  drafts: Record<string, ReceiveDraftLine>
): BuiltReceivePurchaseOrder {
  const lineErrors: Record<string, string> = {};
  const items: ReceivePurchaseOrderLineBody[] = [];

  for (const line of lines) {
    const draft = drafts[line.id];
    const raw = draft?.qty?.trim() ?? "";
    if (raw === "") continue;
    const qty = parseQtyInput(raw);
    const remaining = poLineRemaining(line);
    if (qty === null || qty <= 0) {
      lineErrors[line.id] = "مقدار باید بزرگ‌تر از صفر باشد";
      continue;
    }
    if (qty > remaining + 1e-9) {
      lineErrors[line.id] = `حداکثر ${formatNumber(remaining)} قابل دریافت است`;
      continue;
    }
    const item: ReceivePurchaseOrderLineBody = {
      purchaseOrderItemId: line.id,
      qty: roundQty(qty),
    };
    const batchNumber = draft?.batchNumber?.trim();
    if (batchNumber) item.batchNumber = batchNumber;
    if (draft?.expiryDate) item.expiryDate = draft.expiryDate;
    items.push(item);
  }

  const generalError =
    Object.keys(lineErrors).length > 0
      ? "مقادیر مشخص‌شده را اصلاح کنید"
      : items.length === 0
        ? "حداقل مقدار یک ردیف را وارد کنید"
        : null;

  return { items, lineErrors, generalError };
}

/**
 * The exact `POST /purchase-order/receive` body. `idempotencyKey` identifies
 * the physical delivery and must stay the same across retries of one attempt,
 * so the caller owns it (generated once per open form) instead of this helper.
 */
export function buildReceivePurchaseOrderBody(input: {
  purchaseOrderId: string;
  idempotencyKey: string;
  items: ReceivePurchaseOrderLineBody[];
}): ReceivePurchaseOrderBody {
  return {
    purchaseOrderId: input.purchaseOrderId,
    idempotencyKey: input.idempotencyKey,
    items: input.items,
  };
}

/**
 * A delivery key for one receive attempt: a UUID when the platform has one,
 * a timestamp+counter string otherwise (plain HTTP has no `crypto.randomUUID`).
 * The counter keeps two attempts in the same millisecond distinct.
 */
let receiveKeyCounter = 0;
export function newReceiveIdempotencyKey(
  now: number = Date.now(),
  uuid?: () => string
): string {
  const provider =
    uuid ??
    (typeof globalThis.crypto?.randomUUID === "function"
      ? () => globalThis.crypto.randomUUID()
      : undefined);
  if (provider) return provider();
  receiveKeyCounter += 1;
  return `rcv-${now.toString(36)}-${receiveKeyCounter.toString(36)}`;
}
