import { formatNumber, formatPrice } from "@/libs/price";

/**
 * Valuation report helpers (#204): the per-item share of the tenant total and
 * the row order. Pure, so vitest covers them in Node.
 */

export interface ValuationLineType {
  itemId: string;
  name: string;
  baseUnit: string;
  qty: number;
  value: number;
  lowStock: boolean;
}

export interface ValuationType {
  lines: ValuationLineType[];
  totalValue: number;
}

/**
 * Rows by value, descending, then by name so equal values keep a stable
 * Persian order. The input array is never mutated (it is Redux state).
 */
export function sortValuationLines(
  lines: ValuationLineType[]
): ValuationLineType[] {
  return [...lines].sort(
    (a, b) =>
      b.value - a.value ||
      a.name.localeCompare(b.name, "fa") ||
      a.itemId.localeCompare(b.itemId)
  );
}

/** One row's share of the tenant total as a 0-100 integer bar width. */
export function valuationShare(value: number, total: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(total) || total <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((value / total) * 100)));
}

/** The tenant total; falls back to the row sum when the server sent none. */
export function valuationTotal(valuation: ValuationType | null): number {
  if (!valuation) return 0;
  if (Number.isFinite(valuation.totalValue)) return valuation.totalValue;
  return valuation.lines.reduce((sum, line) => sum + line.value, 0);
}

/** One row's value as money, with the quantity and unit beside it. */
export function valuationLineLabel(line: ValuationLineType): string {
  return `${formatPrice(line.value)} · ${formatNumber(line.qty)} ${line.baseUnit}`;
}
