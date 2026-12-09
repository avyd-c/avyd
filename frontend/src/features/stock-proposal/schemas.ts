import z from "zod";

export const PROPOSAL_KINDS = ["STOCK_IN", "CONSUME", "ADJUSTMENT"] as const;
export type ProposalKindValue = (typeof PROPOSAL_KINDS)[number];

export const PROPOSAL_KIND_OPTIONS: { id: ProposalKindValue; label: string }[] = [
  { id: "STOCK_IN", label: "ورود کالا" },
  { id: "CONSUME", label: "مصرف / خروج" },
  { id: "ADJUSTMENT", label: "اصلاح موجودی" },
];

export const proposalKindLabel = (kind: string) =>
  PROPOSAL_KIND_OPTIONS.find((o) => o.id === kind)?.label ?? kind;

export const PROPOSAL_STATUSES = ["pending", "approved", "rejected"] as const;
export type ProposalStatusValue = (typeof PROPOSAL_STATUSES)[number];

export const PROPOSAL_STATUS_OPTIONS: { id: ProposalStatusValue; label: string }[] = [
  { id: "pending", label: "در انتظار" },
  { id: "approved", label: "تأیید شد" },
  { id: "rejected", label: "رد شد" },
];

export const proposalStatusLabel = (status: string) =>
  PROPOSAL_STATUS_OPTIONS.find((o) => o.id === status)?.label ?? status;

export const ADJUSTMENT_DIRECTIONS = ["IN", "OUT"] as const;

export type StockProposalType = {
  id: string;
  itemId: string;
  itemNameSnapshot: string;
  kind: string;
  qty: number;
  unit: string;
  unitPrice: number | null;
  adjustmentDirection: string | null;
  notes: string;
  status: string;
  proposedBy: string;
  decidedBy: string | null;
  decidedAt: string | null;
  resultingGroupId: string | null;
  createdAt?: string;
  updatedAt?: string;
};

export const createProposalSchema = z.object({
  itemId: z.string().min(1, "کالا را انتخاب کنید"),
  kind: z.enum(PROPOSAL_KINDS, { message: "نوع پیشنهاد معتبر انتخاب کنید" }),
  qty: z.coerce
    .number({ message: "مقدار عددی وارد کنید" })
    .positive("مقدار باید بزرگ‌تر از صفر باشد"),
  unit: z.string().min(1, "واحد الزامی است"),
  unitPrice: z.coerce.number().min(0, "قیمت منفی نباشد").optional(),
  adjustmentDirection: z.enum(ADJUSTMENT_DIRECTIONS).optional(),
  notes: z.string().max(500, "توضیحات حداکثر ۵۰۰ حرف باشد").optional().default(""),
}).superRefine((v, ctx) => {
  if (v.kind === "STOCK_IN" && (v.unitPrice === undefined || v.unitPrice === null)) {
    ctx.addIssue({ code: "custom", message: "قیمت واحد برای ورود کالا الزامی است", path: ["unitPrice"] });
  }
  if (v.kind === "ADJUSTMENT" && !v.adjustmentDirection) {
    ctx.addIssue({ code: "custom", message: "جهت اصلاح را انتخاب کنید", path: ["adjustmentDirection"] });
  }
});

export type CreateProposalValues = z.output<typeof createProposalSchema>;
export type CreateProposalInput = z.input<typeof createProposalSchema>;
// Use as: useForm<CreateProposalInput, unknown, CreateProposalValues>
