/**
 * Pure cash-register list helpers. No JSX, no I/O — safe for vitest.
 *
 * The contract lets an unlinked employee answer `{ items: [] }` (200); the
 * pages must treat `[]`, a missing `items` key and a bare array identically
 * instead of crashing the picker.
 */

export interface CashRegisterLike {
  _id: string;
  name?: string;
  [key: string]: unknown;
}

/** The envelope `data` block in every shape the wire has used. */
export function extractCashRegisterItems(
  payload: unknown
): CashRegisterLike[] {
  if (Array.isArray(payload)) return payload as CashRegisterLike[];
  if (payload && typeof payload === "object") {
    const data = (payload as { data?: unknown }).data;
    if (Array.isArray(data)) return data as CashRegisterLike[];
    if (data && typeof data === "object") {
      const items = (data as { items?: unknown }).items;
      if (Array.isArray(items)) return items as CashRegisterLike[];
    }
    const direct = (payload as { items?: unknown }).items;
    if (Array.isArray(direct)) return direct as CashRegisterLike[];
  }
  return [];
}
