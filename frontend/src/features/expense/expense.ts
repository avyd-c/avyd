import { formatPrice } from "@/libs/price";
import {
  EXPENSE_CATEGORY_OPTIONS,
  isExpenseCategory,
  type ExpenseCreatePayload,
  type ExpenseFilterState,
  type ExpenseInput,
  type ExpenseListQuery,
  type ExpenseUpdatePayload,
  type ExpenseValues,
} from "./schemas";

/**
 * Pure rules behind the expense ledger (#273) and its form. No JSX, no store,
 * no DOM: the things a page gets silently wrong (an empty filter sent as a
 * blank query key, a filter date mangled by a timezone conversion, a form
 * that rewrites `receiptMediaId` to `undefined` instead of clearing it) live
 * here and `expense.spec.ts` pins them.
 */

/** One expense exactly as `GET /expense` returns it (`_id` on the wire). */
export interface ExpenseType {
  _id: string;
  id?: string;
  category: string;
  /** Toman, positive integer. */
  amount: number;
  /** ISO 8601 instant. */
  date: string;
  note: string;
  receiptMediaId: string | null;
  createdAt?: string;
  updatedAt?: string;
}

/** The stable id of a row, whichever spelling the wire used. */
export const expenseId = (expense: ExpenseType): string =>
  expense._id || expense.id || "";

/**
 * Trim + validate one raw date value. Returns the trimmed string when it
 * parses as a date, `""` otherwise. The value is never re-serialised:
 * `new Date("2026-11-10")` parses as UTC midnight, so an `toISOString()`
 * round-trip would shift the calendar day for zones behind UTC. The backend
 * parses the same string, so sending it verbatim keeps both sides on one day.
 */
function normalizeDate(value: unknown): string {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (!trimmed) return "";
  return Number.isNaN(new Date(trimmed).getTime()) ? "" : trimmed;
}

/** Local-midnight milliseconds of one parsed date, the comparison unit. */
function localDayStart(value: string): number {
  const date = new Date(value);
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate()
  ).getTime();
}

/**
 * Local `YYYY-MM-DD` of a parsed date, the ledger filter's day unit.
 *
 * The Jalali pickers hand back local NOON ISO strings. The expense repository
 * reads a full instant literally (`resolveDateBound`), so a noon `from` would
 * exclude that morning's expenses and a noon `to` would stop at lunch. A bare
 * day key means the whole local day on both ends, which is what a day picker
 * promises. Already-bare values pass through untouched.
 */
export function localDayKey(value: unknown): string {
  const normalized = normalizeDate(value);
  if (!normalized) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(normalized)) return normalized;
  const date = new Date(normalized);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

/**
 * Whether the two filter dates may be dispatched. Both sides are optional for
 * the ledger (absent = unbounded), a typed-but-unparseable side is a mistake,
 * and two valid sides must not be inverted on their LOCAL calendar days.
 */
export function isValidExpenseRange(from: unknown, to: unknown): boolean {
  const start = normalizeDate(from);
  const end = normalizeDate(to);
  if (typeof from === "string" && from.trim() !== "" && !start) return false;
  if (typeof to === "string" && to.trim() !== "" && !end) return false;
  if (!start || !end) return true;
  return localDayStart(start) <= localDayStart(end);
}

/**
 * The exact query object for `GET /expense`.
 *
 * Only set, parseable values are present, so an empty filter is never sent as
 * `from=` / `to=` / `category=` (the DTO's `@IsDateString` / `@IsIn` would
 * answer 400 for a blank). `search` is trimmed and capped at the DTO's 80
 * characters, `limit` at its 100 maximum.
 */
export function expenseListQuery(
  filters: ExpenseFilterState = {}
): ExpenseListQuery {
  const query: ExpenseListQuery = {};

  if (
    typeof filters.page === "number" &&
    Number.isFinite(filters.page) &&
    filters.page >= 1
  ) {
    query.page = Math.floor(filters.page);
  }
  if (
    typeof filters.limit === "number" &&
    Number.isFinite(filters.limit) &&
    filters.limit >= 1
  ) {
    query.limit = Math.min(100, Math.floor(filters.limit));
  }

  const from = localDayKey(filters.from);
  if (from) query.from = from;
  const to = localDayKey(filters.to);
  if (to) query.to = to;

  const category =
    typeof filters.category === "string" ? filters.category.trim() : "";
  if (isExpenseCategory(category)) query.category = category;

  const search =
    typeof filters.search === "string"
      ? filters.search.trim().slice(0, 80)
      : "";
  if (search) query.search = search;

  return query;
}

/**
 * An existing row as form values. An unknown category (the server should
 * never send one) falls back to «سایر» so the select still has a valid option;
 * a missing receipt becomes the empty string the picker understands.
 */
export function expenseToFormValues(expense: ExpenseType): ExpenseValues {
  return {
    category: isExpenseCategory(expense.category) ? expense.category : "other",
    amount: expense.amount,
    date: expense.date,
    note: expense.note ?? "",
    receiptMediaId: expense.receiptMediaId ?? "",
  };
}

/** Blank form values for the create modal. */
export function emptyExpenseFormValues(): ExpenseInput {
  return {
    category: "other",
    // "" instead of 0: the price box starts empty ("0" would have to be
    // cleared first) and the schema rejects it with its Persian message.
    amount: "",
    date: "",
    note: "",
    receiptMediaId: "",
  };
}

/**
 * `POST /expense/create` body. Empty optional fields are omitted, never sent
 * as `""`: `receiptMediaId` is `@IsUUID` and a blank would be a 400.
 */
export function expenseFormToCreatePayload(
  values: ExpenseValues
): ExpenseCreatePayload {
  const payload: ExpenseCreatePayload = {
    category: values.category,
    amount: values.amount,
    date: values.date,
  };
  const note = values.note?.trim();
  if (note) payload.note = note;
  if (values.receiptMediaId) payload.receiptMediaId = values.receiptMediaId;
  return payload;
}

/**
 * `POST /expense/update` body. Every editable field is sent, so erasing the
 * note (`""`) and removing the receipt (`null`) are real changes; the backend
 * treats `undefined` as untouched, which is why the receipt can never be
 * omitted here.
 */
export function expenseFormToUpdatePayload(
  id: string,
  values: ExpenseValues
): ExpenseUpdatePayload {
  return {
    id,
    category: values.category,
    amount: values.amount,
    date: values.date,
    note: values.note?.trim() ?? "",
    receiptMediaId: values.receiptMediaId ? values.receiptMediaId : null,
  };
}

/**
 * Sum of the amounts that are real money: finite and positive. A missing or
 * malformed amount contributes 0 instead of poisoning the total with `NaN`.
 */
export function sumExpenseAmounts(
  items: readonly { amount?: unknown }[]
): number {
  return items.reduce((sum, item) => {
    const amount = item.amount;
    return typeof amount === "number" &&
      Number.isFinite(amount) &&
      amount > 0
      ? sum + amount
      : sum;
  }, 0);
}

/**
 * A Toman amount for display. `0` prints as «۰ تومان» (a real zero) while a
 * missing or non-numeric value prints «—»: the two must never look alike.
 */
export function formatExpenseAmount(amount: unknown): string {
  return typeof amount === "number" && Number.isFinite(amount)
    ? formatPrice(amount)
    : "—";
}

/** The category filter options, including the «همه» reset. */
export const EXPENSE_FILTER_OPTIONS: { value: string; label: string }[] = [
  { value: "", label: "همه دسته‌ها" },
  ...EXPENSE_CATEGORY_OPTIONS.map((option) => ({
    value: option.id,
    label: option.label,
  })),
];
