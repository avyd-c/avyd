import { formatNumber, normalizeDigits } from "@/libs/price";
import { isBareEnvelope } from "@/libs/api-errors";
import type { DsTone } from "@/libs/ds";
import {
  INVENTORY_UNIT_OPTIONS,
  unitLabel,
  type InventoryUnit,
} from "./schemas";

/**
 * DS v3 pure helpers for the inventory pages (list + detail).
 * No JSX, no I/O — safe for vitest.
 *
 * The list table and the detail header/batch table only ever ask two
 * questions — "how is the stock?" and "how is the expiry?" — so both answers
 * live here next to the Badge tones the pages render, instead of as inline
 * ternaries in the JSX.
 */

/** Milliseconds in one day; the unit `daysUntilExpiry` counts in. */
const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** Within this many days an expiry stops being fresh and becomes soon. */
export const EXPIRY_SOON_DAYS = 7;

/**
 * Whole days from now until `expiryDate`, rounded up so a date later today
 * still counts as 0 days out (not yet overdue). Past dates go negative.
 * Returns `null` when there is no date or it does not parse — a batch
 * without an expiry is not "expired", it is unknown.
 */
export function daysUntilExpiry(
  expiryDate: string | null | undefined,
): number | null {
  if (!expiryDate) return null;
  const target = new Date(expiryDate).getTime();
  if (!Number.isFinite(target)) return null;
  return Math.ceil((target - Date.now()) / MS_PER_DAY);
}

/**
 * Stock badge tone for a list row or the detail header.
 * Zero or negative stock is out (`danger`), at-or-below the minimum is low
 * (`warning`), anything above is ok (`neutral`). Unknown quantities (NaN,
 * Infinity) match nothing and fall through to `neutral`.
 */
export function stockTone(qty: number, min: number): DsTone {
  if (qty <= 0) return "danger";
  if (qty <= min) return "warning";
  return "neutral";
}

/**
 * The health badge for a list/detail row, or `null` when there is nothing to
 * warn about — healthy stock renders no badge, never a «مناسب» pill. Negative
 * stock is its own alarm («موجودی منفی»), exactly zero is out («ناموجود»),
 * and positive stock at or below the minimum is low («کم‌موجودی»). An
 * unreadable quantity (NaN/Infinity) badges nothing rather than alarming.
 */
export function stockHealthBadge(item: {
  currentStock: number;
  minStock: number;
}): { label: string; tone: DsTone } | null {
  const { currentStock, minStock } = item;
  if (!Number.isFinite(currentStock)) return null;
  if (currentStock < 0) return { label: "موجودی منفی", tone: "danger" };
  if (currentStock === 0) return { label: "ناموجود", tone: "danger" };
  if (currentStock <= minStock) return { label: "کم‌موجودی", tone: "warning" };
  return null;
}

/**
 * Expiry badge tone for a batch.
 * Past dates are expired (`danger`), anything within `EXPIRY_SOON_DAYS` is
 * soon (`warning`), the rest is fresh (`neutral`). Unknown input (null,
 * undefined, NaN) falls back to `neutral`.
 */
export function expiryTone(daysLeft: number | null | undefined): DsTone {
  if (
    daysLeft === null ||
    daysLeft === undefined ||
    !Number.isFinite(daysLeft)
  ) {
    return "neutral";
  }
  if (daysLeft < 0) return "danger";
  if (daysLeft <= EXPIRY_SOON_DAYS) return "warning";
  return "neutral";
}

/**
 * A stock quantity for a read-only surface: Persian digits and grouping via
 * the one shared formatter, `—` when there is nothing to print.
 */
export function formatStockQty(
  value: number | string | null | undefined,
): string {
  return formatNumber(value);
}

/**
 * A quantity typed into a form: Persian, Latin or Arabic-Indic digits with one
 * decimal point. Returns `null` for an empty or unreadable box (never `0`, so a
 * caller can tell "not entered" from "entered zero").
 */
export function parseQtyInput(
  raw: string | number | null | undefined,
): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  const normalized = normalizeDigits(raw);
  if (normalized === "") return null;
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}

/** Quantities are stored with 6 decimals; kill float noise like 0.30000000004. */
export function roundQty(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

/** An ISO date for a Persian dashboard cell, or a dash when there is none. */
export function formatFaDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("fa-IR", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

/** The same date with the clock, for detail headers and receipts. */
export function formatFaDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("fa-IR", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * How the three storage base units read to a Persian owner.
 *
 * The API stores grams, millilitres and pieces (`g` / `ml` / `pcs`). A normal
 * user buys flour in kilos and milk in litres, so the read-only surfaces show
 * the natural unit (`kg` / `liter` / `عدد`) while the wire keeps the base
 * unit. `factor` converts one natural unit into its base unit.
 */
interface BaseUnitInfo {
  label: string;
  naturalUnit: InventoryUnit;
  naturalLabel: string;
  factor: number;
}

const BASE_UNIT_INFO: Record<string, BaseUnitInfo> = {
  g: { label: "گرم", naturalUnit: "kg", naturalLabel: "کیلوگرم", factor: 1000 },
  ml: {
    label: "میلی‌لیتر",
    naturalUnit: "liter",
    naturalLabel: "لیتر",
    factor: 1000,
  },
  pcs: { label: "عدد", naturalUnit: "عدد", naturalLabel: "عدد", factor: 1 },
};

/** Units a form may offer for an item with this base unit. */
const UNIT_FAMILY: Record<string, InventoryUnit[]> = {
  g: ["kg", "g"],
  ml: ["liter", "ml"],
  pcs: ["عدد"],
};

/** How many base units one input unit contains. */
const TO_BASE_FACTOR: Record<InventoryUnit, number> = {
  kg: 1000,
  g: 1,
  liter: 1000,
  ml: 1,
  عدد: 1,
};

/** A friendly name for the storage base unit (`g` → «گرم»). */
export function baseUnitLabel(baseUnit: string): string {
  return BASE_UNIT_INFO[baseUnit]?.label ?? unitLabel(baseUnit);
}

/**
 * The units a movement form may offer. Offering `liter` on a gram item is what
 * turned a simple typo into a failed request, so the form only ever shows the
 * item's own family.
 */
export function unitOptionsForBase(
  baseUnit: string,
): { id: InventoryUnit; label: string }[] {
  const family = UNIT_FAMILY[baseUnit];
  if (!family) return INVENTORY_UNIT_OPTIONS;
  return INVENTORY_UNIT_OPTIONS.filter((option) => family.includes(option.id));
}

/**
 * The unit a form starts on: `kg` for mass, `liter` for volume, `عدد` for
 * counts. This is the unit an owner thinks in, not the storage unit.
 */
export function naturalUnitForBase(baseUnit: string): InventoryUnit {
  return BASE_UNIT_INFO[baseUnit]?.naturalUnit ?? "kg";
}

/** Convert a quantity typed in `unit` into the item's base unit. */
export function toBaseQuantity(qty: number, unit: string): number {
  return qty * (TO_BASE_FACTOR[unit as InventoryUnit] ?? 1);
}

/** Convert a base quantity back into the natural unit for display/edit. */
export function fromBaseQuantity(qtyBase: number, baseUnit: string): number {
  return qtyBase / (BASE_UNIT_INFO[baseUnit]?.factor ?? 1);
}

/** The balance after a movement, before the server confirms it. */
export function previewBaseQuantity(
  currentStock: number,
  qty: number,
  unit: string,
): number {
  return currentStock + toBaseQuantity(qty, unit);
}

/**
 * A stock quantity for a read-only surface: base quantities of a kilo or more
 * are shown in the natural unit (`۵ کیلوگرم`, `۱٫۵ لیتر`), smaller ones stay in
 * the base unit (`۵۰۰ گرم`). `—` when there is no readable value.
 */
export function formatBaseQuantity(
  value: number | string | null | undefined,
  baseUnit: string,
): string {
  if (value === null || value === undefined || value === "") return "—";
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric)) return "—";
  const info = BASE_UNIT_INFO[baseUnit];
  if (!info) return `${formatNumber(numeric)} ${baseUnit}`;
  if (info.factor > 1 && Math.abs(numeric) >= info.factor) {
    return `${formatNumber(numeric / info.factor)} ${info.naturalLabel}`;
  }
  return `${formatNumber(numeric)} ${info.label}`;
}

/**
 * A per-base-unit cost, restated per natural unit so a row never reads
 * «۰ تومان». A cost of 0.1 per gram becomes 100 per kilo — the number the
 * owner actually paid at the market.
 */
export function unitCostForDisplay(
  unitCostPerBase: number,
  baseUnit: string,
): { value: number; unit: string } {
  const info = BASE_UNIT_INFO[baseUnit];
  if (!info) return { value: unitCostPerBase, unit: baseUnit };
  return {
    value: unitCostPerBase * info.factor,
    unit: info.naturalLabel,
  };
}

/**
 * The next batch FIFO consumption draws from: batches arrive ordered by
 * `receivedAt` ascending, so the first one still holding stock (and not
 * flagged depleted) is next. `null` when every batch is spent.
 */
export function nextBatchId(
  batches: readonly { _id: string; remainingQty: number; isDepleted: boolean }[],
): string | null {
  for (const batch of batches) {
    if (batch.remainingQty > 0 && !batch.isDepleted) return batch._id;
  }
  return null;
}

/** The list heading for the active filter combination. */
export function inventoryListHeading(filters: {
  lowStock: boolean;
  includeInactive: boolean;
}): string {
  if (filters.lowStock) return "کالاهای کم‌موجود";
  if (filters.includeInactive) return "همه کالاها";
  return "کالاهای فعال";
}

/**
 * Whether a stock snapshot captured before a mutation no longer matches the
 * fresh value, beyond float noise (quantities are stored to 6 decimals, so
 * `1e-9` of slack absorbs representation jitter without hiding a real
 * change). With a non-finite input there is no distance to measure, so the
 * values are compared as-is: equal sentinels are not stale, anything else is.
 */
export function isStaleStockSnapshot(captured: number, fresh: number): boolean {
  if (!Number.isFinite(captured) || !Number.isFinite(fresh)) {
    return captured !== fresh;
  }
  return Math.abs(captured - fresh) > 1e-9;
}

/**
 * Did a stock mutation definitively fail (`"failed"`), or may its response
 * have been lost on the wire (`"unknown"` — the write might have landed)?
 *
 * Thunks reject with the bare envelope when the server answered, and with the
 * bare string «خطای ناشناخته رخ داد.» (`handleError`) when it did not, so a
 * string rejection is unknown. An axios-like error carrying no usable
 * response — no `response` at all, an empty one, or one with neither `data`
 * nor `status` — also proves nothing either way. A bare envelope, a response
 * carrying `data`/`status`, and anything unrecognised are treated as failed:
 * only the shapes that demonstrably never reached (or never returned from)
 * the server earn the benefit of the doubt.
 */
export function classifyStockSubmitFailure(err: unknown): "unknown" | "failed" {
  if (typeof err === "string") return "unknown";
  if (typeof err !== "object" || err === null) return "failed";
  const record = err as Record<string, unknown>;
  if ("response" in record) {
    const response = record.response;
    if (typeof response === "object" && response !== null) {
      const res = response as Record<string, unknown>;
      if (res.data !== undefined) return "failed";
      if (typeof res.status === "number" && Number.isFinite(res.status)) {
        return "failed";
      }
    }
    return "unknown";
  }
  // An `Error` also satisfies `isBareEnvelope` (a string `message`, no
  // `response`), so the network-error shapes are ruled out before it.
  if (err instanceof Error) return "unknown";
  if ("request" in record || record.isAxiosError === true) return "unknown";
  if (isBareEnvelope(err)) return "failed";
  return "failed";
}
