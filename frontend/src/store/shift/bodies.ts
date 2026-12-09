/**
 * Pure shift helpers for the cash contract (clock-in + own-history).
 * No JSX, no I/O — safe for vitest.
 *
 * The wire rule is simple and role-blind on the client: `POST /shift/clock-in`
 * takes EXACTLY `{ cashRegisterId, openingCash? }` — `employeeId` is never
 * sent (employee callers are resolved from the token, owner self-open is
 * `absent/null`, owner-for-employee opens are out of scope for this UI).
 */

export interface ShiftLike {
  _id?: string;
  employeeId?: string | null;
  [key: string]: unknown;
}

export interface ClockInInput {
  cashRegisterId: string;
  /** Raw form value — `""` means "not set" and is omitted. */
  openingCash?: string | number | null;
}

export interface ClockInResult {
  body?: { cashRegisterId: string; openingCash?: number };
  /** Persian, display-ready — the caller shows it verbatim. */
  error?: string;
}

/**
 * Exact `POST /shift/clock-in` body. `employeeId` is never emitted here:
 * the employee identity comes from the session cookie and an owner self-open
 * is the absent field (contract: absent/null = self, no assignment check).
 * Blank `openingCash` is omitted (optional, `Min(0)` when present); a
 * negative or non-numeric value is a Persian error, never a 400.
 */
export function buildClockInBody(input: ClockInInput): ClockInResult {
  const cashRegisterId =
    typeof input.cashRegisterId === "string"
      ? input.cashRegisterId.trim()
      : "";
  if (!cashRegisterId) {
    return { error: "صندوق را انتخاب کن." };
  }
  const raw = input.openingCash;
  if (raw === undefined || raw === null || raw === "") {
    return { body: { cashRegisterId } };
  }
  const amount = typeof raw === "number" ? raw : Number(String(raw).trim());
  if (!Number.isFinite(amount) || amount < 0) {
    return { error: "مبلغ اولیه نامعتبر است." };
  }
  return { body: { cashRegisterId, openingCash: amount } };
}

export type ShiftRole = "user" | "admin" | "employee" | string;

/**
 * Own-history filter for «شیفت من».
 * - role=employee: the backend forces the list to the caller, so the rows
 *   are returned verbatim (filtering client-side by a guessed id would hide
 *   rows the server already scoped).
 * - role=user/admin: only owner self-opens (`employeeId` null/undefined) —
 *   an owner's «شیفت من» is their own till, not the staff roster.
 */
export function selectOwnShifts<T extends ShiftLike>(
  shifts: readonly T[],
  role: ShiftRole | null | undefined
): T[] {
  if (!Array.isArray(shifts)) return [];
  if (role === "employee") return [...shifts];
  return shifts.filter((shift) => !shift?.employeeId);
}

/**
 * Whether the register picker has anything to offer. An employee whose owner
 * linked no register gets `{ items: [] }` (200) — the page must explain the
 * assignment instead of rendering an empty `<select>`.
 */
export function hasAssignableRegisters(
  items: readonly unknown[] | null | undefined
): boolean {
  return Array.isArray(items) && items.length > 0;
}
