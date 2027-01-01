import type { DsTone } from "@/libs/ds";
import { formatNumber } from "@/libs/price";
import {
  baseUnitLabel,
  formatBaseQuantity,
  fromBaseQuantity,
  naturalUnitForBase,
  parseQtyInput,
  roundQty,
  toBaseQuantity,
} from "./stock";

/**
 * Physical stock-count helpers (#204): wire types, lifecycle labels/tones,
 * progress and variance, and the exact bodies for create/update. Pure, so
 * vitest covers them in Node.
 */

export type InventoryCountStatus =
  | "draft"
  | "counted"
  | "approved"
  | "cancelled";

/** One line on the wire; every quantity is in the item's base unit. */
export interface InventoryCountLineType {
  id: string;
  itemId: string;
  itemName: string;
  baseUnit: string;
  systemQty: number;
  countedQty: number | null;
  variance: number | null;
}

/** One stock count on the wire (`GET /inventory-count`). */
export interface InventoryCountType {
  id: string;
  status: InventoryCountStatus;
  notes: string;
  countedBy: string | null;
  approvedBy: string | null;
  countedAt: string | null;
  approvedAt: string | null;
  cancelledAt: string | null;
  resultingGroupId: string | null;
  lineCount: number;
  varianceLineCount: number;
  lines: InventoryCountLineType[];
  createdAt: string;
  updatedAt: string;
}

export const INVENTORY_COUNT_STATUS_OPTIONS: {
  id: InventoryCountStatus;
  label: string;
}[] = [
  { id: "draft", label: "پیش‌نویس" },
  { id: "counted", label: "ارسال‌شده برای تأیید" },
  { id: "approved", label: "تأییدشده" },
  { id: "cancelled", label: "لغوشده" },
];

export function inventoryCountStatusLabel(status: string): string {
  return (
    INVENTORY_COUNT_STATUS_OPTIONS.find((s) => s.id === status)?.label ?? status
  );
}

/** Explicit vocabulary map; the generic `dsToneFromStatus` would say `info`. */
export function inventoryCountStatusTone(status: string): DsTone {
  switch (status) {
    case "approved":
      return "success";
    case "counted":
      return "warning";
    case "cancelled":
      return "danger";
    default:
      return "neutral";
  }
}

/** Lines already counted, over the total, as a 0-100 integer. */
export function countProgress(count: InventoryCountType): number {
  const total = count.lines.length || count.lineCount;
  if (total === 0) return 0;
  const done = count.lines.filter((line) => line.countedQty !== null).length;
  return Math.min(100, Math.max(0, Math.round((done / total) * 100)));
}

/** Lines that already carry a counted quantity (a counted `0` counts). */
export function countedLineCount(
  lines: readonly InventoryCountLineType[]
): number {
  return lines.filter((line) => line.countedQty !== null).length;
}

/** Whether every line has a counted quantity (what submit requires). */
export function countIsComplete(count: InventoryCountType): boolean {
  return count.lines.length > 0 && count.lines.every((l) => l.countedQty !== null);
}

export interface CountVarianceBreakdown {
  /** Lines counted above the system quantity. */
  surplus: number;
  /** Lines counted below the system quantity. */
  shortage: number;
  /** Counted lines that match exactly (nothing will be adjusted). */
  even: number;
  /** Lines still without a count. */
  uncounted: number;
}

/**
 * Line counts by variance sign. A quantity sum across lines would be wrong
 * (grams plus pieces), so the summary counts lines, and each line shows its
 * own variance in its own unit.
 */
export function countVarianceBreakdown(
  lines: InventoryCountLineType[]
): CountVarianceBreakdown {
  const result: CountVarianceBreakdown = {
    surplus: 0,
    shortage: 0,
    even: 0,
    uncounted: 0,
  };
  for (const line of lines) {
    if (line.countedQty === null || line.variance === null) {
      result.uncounted += 1;
    } else if (line.variance > 0) {
      result.surplus += 1;
    } else if (line.variance < 0) {
      result.shortage += 1;
    } else {
      result.even += 1;
    }
  }
  return result;
}

/**
 * A signed variance in the item's natural display unit (`+۱ کیلوگرم`), so the
 * badge reads in the same unit as the edit box instead of a bare base number.
 * `—` while the line is uncounted.
 */
export function formatVarianceInUnit(
  variance: number | null,
  baseUnit: string
): string {
  if (variance === null || !Number.isFinite(variance)) return "—";
  if (variance === 0) return `${formatNumber(0)} ${baseUnitLabel(baseUnit)}`;
  const magnitude = formatBaseQuantity(Math.abs(variance), baseUnit);
  return variance > 0 ? `+${magnitude}` : `−${magnitude}`;
}

/** Variance badge tone: surplus green, shortage red, equal/missing muted. */
export function varianceTone(variance: number | null): DsTone {
  if (variance === null || variance === 0) return "neutral";
  return variance > 0 ? "success" : "danger";
}

export function countCanEdit(status: string): boolean {
  return status === "draft";
}

export function countCanSubmit(count: InventoryCountType): boolean {
  return count.status === "draft" && countIsComplete(count);
}

export function countCanApprove(status: string): boolean {
  return status === "counted";
}

export function countCanCancel(status: string): boolean {
  return status === "draft" || status === "counted";
}

export function countCanDelete(status: string): boolean {
  return status === "draft";
}

export interface InventoryCountListParams {
  status?: InventoryCountStatus;
  page?: number;
  limit?: number;
}

export function inventoryCountListParams(input: {
  status?: InventoryCountStatus | "";
  page?: number;
  limit?: number;
}): InventoryCountListParams {
  return {
    status: input.status || undefined,
    page: input.page,
    limit: input.limit,
  };
}

// ------------------------------------------------------------------- create

/** The item fields the create form needs from `GET /inventory/items`. */
export interface CountItemOption {
  _id: string;
  name: string;
  baseUnit: string;
}

/** One editable line of the create form. */
export interface CountDraftLine {
  itemId: string;
  countedQty: string;
}

export interface CreateInventoryCountLineBody {
  itemId: string;
  countedQty?: number;
  unit?: string;
}

export interface CreateInventoryCountBody {
  lines: CreateInventoryCountLineBody[];
  notes?: string;
}

export interface BuiltCreateInventoryCount {
  body: CreateInventoryCountBody | null;
  /** Persian messages keyed by draft-line index (0-based). */
  lineErrors: Record<number, string>;
  generalError: string | null;
}

/**
 * Exact `POST /inventory-count/create` body. A counted quantity is optional at
 * creation (the count can be opened empty and filled later); when present it is
 * sent in the item's natural unit, which the backend converts to base.
 */
export function buildCreateInventoryCountBody(input: {
  notes?: string;
  lines: CountDraftLine[];
  items: CountItemOption[];
}): BuiltCreateInventoryCount {
  const lineErrors: Record<number, string> = {};
  const seen = new Set<string>();
  const lines: CreateInventoryCountLineBody[] = [];

  input.lines.forEach((line, index) => {
    if (!line.itemId) {
      lineErrors[index] = "کالا را انتخاب کنید";
      return;
    }
    if (seen.has(line.itemId)) {
      lineErrors[index] = "این کالا در فهرست تکراری است";
      return;
    }
    seen.add(line.itemId);
    const item = input.items.find((candidate) => candidate._id === line.itemId);
    if (!item) {
      lineErrors[index] = "کالای انتخاب‌شده در انبار پیدا نشد";
      return;
    }
    const body: CreateInventoryCountLineBody = { itemId: line.itemId };
    const raw = line.countedQty.trim();
    if (raw !== "") {
      const qty = parseQtyInput(raw);
      if (qty === null || qty < 0) {
        lineErrors[index] = "مقدار شمارش‌شده معتبر نیست";
        return;
      }
      body.countedQty = qty;
      body.unit = naturalUnitForBase(item.baseUnit);
    }
    lines.push(body);
  });

  const generalError =
    input.lines.length === 0
      ? "حداقل یک ردیف اضافه کنید"
      : Object.keys(lineErrors).length > 0
        ? "ردیف‌های مشخص‌شده را اصلاح کنید"
        : null;

  if (generalError) {
    return { body: null, lineErrors, generalError };
  }

  const body: CreateInventoryCountBody = { lines };
  const notes = input.notes?.trim();
  if (notes) body.notes = notes;
  return { body, lineErrors, generalError: null };
}

// ------------------------------------------------------------------- update

export interface UpdateInventoryCountLineBody {
  lineId: string;
  countedQty: number;
  unit?: string;
}

export interface UpdateInventoryCountBody {
  countId: string;
  /** Omitted for a notes-only edit: the backend rejects an empty array. */
  lines?: UpdateInventoryCountLineBody[];
  notes?: string;
}

export interface BuiltUpdateInventoryCount {
  body: UpdateInventoryCountBody | null;
  /** Persian messages keyed by count line id. */
  lineErrors: Record<string, string>;
  generalError: string | null;
}

/**
 * Exact `POST /inventory-count/update` body from the detail editor. A blank
 * box is skipped (the API has no "un-count" operation), a negative or
 * unreadable one is an error, and the entered value is sent in the line's
 * natural unit so the owner types kilos, not grams.
 */
export function buildUpdateInventoryCountBody(input: {
  count: InventoryCountType;
  /** Raw input per line id; a blank value is skipped. */
  values: Record<string, string>;
  notes?: string;
}): BuiltUpdateInventoryCount {
  const lineErrors: Record<string, string> = {};
  const lines: UpdateInventoryCountLineBody[] = [];
  const byId = new Map(input.count.lines.map((line) => [line.id, line]));

  for (const [lineId, raw] of Object.entries(input.values)) {
    const line = byId.get(lineId);
    if (!line) continue;
    const text = raw.trim();
    if (text === "") continue;
    const qty = parseQtyInput(text);
    if (qty === null || qty < 0) {
      lineErrors[lineId] = "مقدار شمارش‌شده معتبر نیست";
      continue;
    }
    lines.push({
      lineId,
      countedQty: qty,
      unit: naturalUnitForBase(line.baseUnit),
    });
  }

  const notesChanged = input.notes !== undefined;
  // A per-line error means the edit is inconsistent: never save the valid
  // half and leave the invalid half behind (same rule as create).
  if (Object.keys(lineErrors).length > 0) {
    return {
      body: null,
      lineErrors,
      generalError: "مقادیر مشخص‌شده را اصلاح کنید",
    };
  }
  if (lines.length === 0 && !notesChanged) {
    return {
      body: null,
      lineErrors,
      generalError: "مقداری برای ذخیره وارد نشده است",
    };
  }

  const body: UpdateInventoryCountBody = { countId: input.count.id };
  // `lines` is omitted when empty: the backend DTO rejects `[]`
  // (`@ArrayMinSize(1)`), so a notes-only edit must send notes alone.
  if (lines.length > 0) body.lines = lines;
  if (notesChanged) body.notes = input.notes?.trim() ?? "";
  return { body, lineErrors, generalError: null };
}

/**
 * The natural-unit value shown in the edit box for a line: an uncounted line
 * starts blank, a counted one is converted from base so `۵۰۰۰ گرم` reads `۵`.
 */
export function countLineInputValue(line: InventoryCountLineType): string {
  if (line.countedQty === null) return "";
  return String(roundQty(fromBaseQuantity(line.countedQty, line.baseUnit)));
}

/**
 * The variance the edited value would produce, before saving: the typed
 * natural-unit quantity converted to base minus the frozen system quantity.
 * `null` while the box is empty or unreadable.
 */
export function previewVariance(
  line: InventoryCountLineType,
  raw: string
): number | null {
  const qty = parseQtyInput(raw);
  if (qty === null) return null;
  const qtyBase = toBaseQuantity(qty, naturalUnitForBase(line.baseUnit));
  return roundQty(qtyBase - line.systemQty);
}
