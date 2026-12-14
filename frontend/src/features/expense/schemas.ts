import z from "zod";

/**
 * The expense ledger's client contract (#273, backend #271).
 *
 * The category list mirrors `backend/src/expense/expense-categories.ts`: a
 * category is an opaque wire code, so the Persian label lives only here and an
 * unknown code is echoed rather than hidden.
 */
export const EXPENSE_CATEGORIES = [
  "rent",
  "utilities",
  "supplies",
  "salaries",
  "marketing",
  "other",
] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const EXPENSE_CATEGORY_OPTIONS: {
  id: ExpenseCategory;
  label: string;
}[] = [
  { id: "rent", label: "اجاره" },
  { id: "utilities", label: "قبوض و آب و برق" },
  { id: "supplies", label: "ملزومات و خرید" },
  { id: "salaries", label: "حقوق و دستمزد" },
  { id: "marketing", label: "بازاریابی و تبلیغات" },
  { id: "other", label: "سایر" },
];

/** Persian label of a category code; an unknown code is echoed verbatim. */
export const expenseCategoryLabel = (category: string): string =>
  EXPENSE_CATEGORY_OPTIONS.find((option) => option.id === category)?.label ??
  category;

/** Whether a raw string is one of the ledger's categories. */
export const isExpenseCategory = (
  value: unknown
): value is ExpenseCategory =>
  typeof value === "string" &&
  (EXPENSE_CATEGORIES as readonly string[]).includes(value);

/** Largest accepted amount, in the app money unit (Toman) — mirrors the DTO. */
export const EXPENSE_AMOUNT_MAX = 1_000_000_000;

/** Note length cap shared by create and update — mirrors the DTO. */
export const EXPENSE_NOTE_MAX_LENGTH = 1000;

/**
 * One expense form, shared by create and edit. The date is the ISO string the
 * Jalali picker produces (local noon, so the day never shifts), and the
 * receipt is the media library's UUID (`""` = no receipt).
 */
export const expenseSchema = z.object({
  category: z.enum(EXPENSE_CATEGORIES, {
    message: "دسته‌بندی هزینه را انتخاب کنید",
  }),
  amount: z.coerce
    .number({ message: "مبلغ را عددی وارد کنید" })
    .int("مبلغ باید عدد صحیح باشد")
    .min(1, "مبلغ باید بزرگ‌تر از صفر باشد")
    .max(EXPENSE_AMOUNT_MAX, "مبلغ بیش از حد مجاز است"),
  date: z.string().min(1, "تاریخ هزینه را انتخاب کنید"),
  note: z
    .string()
    .max(EXPENSE_NOTE_MAX_LENGTH, "توضیحات حداکثر ۱۰۰۰ حرف باشد")
    .optional()
    .default(""),
  receiptMediaId: z.string().optional().default(""),
});

export type ExpenseValues = z.output<typeof expenseSchema>;
export type ExpenseInput = z.input<typeof expenseSchema>;
// Use as: useForm<ExpenseInput, unknown, ExpenseValues>

/** Raw filter state kept by the page; `expenseListQuery` turns it into params. */
export interface ExpenseFilterState {
  page?: number;
  limit?: number;
  from?: string;
  to?: string;
  category?: string;
  search?: string;
}

/** The exact query `GET /expense` accepts (empty keys are omitted). */
export interface ExpenseListQuery {
  page?: number;
  limit?: number;
  from?: string;
  to?: string;
  category?: string;
  search?: string;
}

/** `POST /expense/create` body. */
export interface ExpenseCreatePayload {
  category: string;
  amount: number;
  date: string;
  note?: string;
  receiptMediaId?: string;
}

/** `POST /expense/update` body: `id` plus the changed fields. */
export interface ExpenseUpdatePayload {
  id: string;
  category?: string;
  amount?: number;
  date?: string;
  note?: string;
  receiptMediaId?: string | null;
}
