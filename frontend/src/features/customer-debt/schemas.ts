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
  /** Open rows (`paid < total`) and distinct debtor phones, tenant-wide. */
  openCount: number;
  debtorsCount: number;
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
  history: { from: string; to: string; at: string; by: string; note: string }[];
};

export const settleDebtSchema = z.object({
  orderId: z.string().min(1, "شناسه سفارش الزامی است"),
  amount: z.coerce
    .number({ message: "مبلغ عددی وارد کنید" })
    .int("مبلغ باید عدد صحیح باشد")
    .min(1, "مبلغ حداقل ۱ تومان باشد")
    .max(1000000000, "مبلغ بیش از حد مجاز است"),
});

export type SettleDebtValues = z.output<typeof settleDebtSchema>;
export type SettleDebtInput = z.input<typeof settleDebtSchema>;
// Use as: useForm<SettleDebtInput, unknown, SettleDebtValues>
