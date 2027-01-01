import z from "zod";

export type CustomerDebtItemType = {
  orderId: string;
  /** CRM link when the ledger row resolved one; null for phone-only rows. */
  customerId: string | null;
  customerPhone: string;
  customerName: string;
  orderNumber: string;
  status: string;
  total: number;
  paid: number;
  balance: number;
  /** Ledger row creation — the debt's age (overdue highlighting). */
  createdAt: string;
  orderCreatedAt: string | null;
};

export type CustomerDebtTotalsType = {
  count: number;
  total: number;
  paid: number;
  balance: number;
  /** Open rows (`paid < total`) and distinct debtor customers, tenant-wide. */
  openCount: number;
  debtorsCount: number;
  /** Open rows with no CRM customer link — they need a manual review. */
  unlinkedOpenCount: number;
  unlinkedDebtorsCount: number;
};

/** How a settlement was received at the counter. */
export const SETTLE_DEBT_METHODS = ["cash", "card"] as const;
export type SettleDebtMethod = (typeof SETTLE_DEBT_METHODS)[number];

/** One recorded collection on a debt, oldest first (detail `payments`). */
export type CustomerDebtPaymentType = {
  id: string;
  amount: number;
  method: string | null;
  paidAfter: number;
  balanceAfter: number;
  createdAt: string;
  actorId: string | null;
};

export type CustomerDebtDetailType = {
  debt: {
    orderId: string;
    customerId: string | null;
    customerPhone: string;
    total: number;
    paid: number;
    balance: number;
    createdAt: string;
  };
  order: {
    orderNumber: string;
    customerName: string;
    customerPhone: string;
    total: number;
    status: string;
  };
  /** Collections recorded against this debt, oldest first. */
  payments: CustomerDebtPaymentType[];
  history: { from: string; to: string; at: string; by: string; note: string }[];
};

/** The flat settle answer (`data` of the envelope). */
export type SettleDebtResultType = {
  orderId: string;
  customerPhone: string;
  total: number;
  paid: number;
  balance: number;
  paymentId: string;
  method: string | null;
};

/**
 * The settle wire body. `amount` is the stored money unit as-is (the UI
 * labels it تومان and never converts). `method` is required by the redesign;
 * `idempotencyKey` (≤80 chars) makes a retried submit replay instead of
 * double-collecting.
 */
export const settleDebtSchema = z.object({
  orderId: z.string().min(1, "شناسه سفارش الزامی است"),
  amount: z.coerce
    .number({ message: "مبلغ عددی وارد کنید" })
    .int("مبلغ باید عدد صحیح باشد")
    .min(1, "مبلغ حداقل ۱ تومان باشد")
    .max(1000000000, "مبلغ بیش از حد مجاز است"),
  method: z.enum(SETTLE_DEBT_METHODS, {
    message: "روش دریافت را انتخاب کنید",
  }),
  idempotencyKey: z.string().min(1).max(80).optional(),
});

export type SettleDebtValues = z.output<typeof settleDebtSchema>;
export type SettleDebtInput = z.input<typeof settleDebtSchema>;
// Use as: useForm<SettleDebtInput, unknown, SettleDebtValues>

/** How the settle amount is picked: nothing yet, the whole balance, or typed. */
export const SETTLE_AMOUNT_MODES = ["full", "custom"] as const;
export type SettleAmountMode = (typeof SETTLE_AMOUNT_MODES)[number];

/**
 * The settle modal's own form shape. Amount validity against the *live*
 * balance cannot live in a static zod schema, so the modal validates with
 * `validateSettleAmount` (display.ts) and only then builds the wire body
 * above. `customAmount` stays the raw typed text (grouped on display);
 * `mode`/`method` are optional here so the Persian inline errors come from
 * the helper, not from zod's generic enum wording.
 */
export const settleDebtFormSchema = z.object({
  orderId: z.string().min(1, "شناسه سفارش الزامی است"),
  mode: z.enum(SETTLE_AMOUNT_MODES).optional(),
  customAmount: z.string(),
  method: z.enum(SETTLE_DEBT_METHODS).optional(),
});

export type SettleDebtFormValues = z.output<typeof settleDebtFormSchema>;
export type SettleDebtFormInput = z.input<typeof settleDebtFormSchema>;
// Use as: useForm<SettleDebtFormInput, unknown, SettleDebtFormValues>
