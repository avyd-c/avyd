import z from "zod";

export const COMPLAINT_TYPES = [
  "food_quality",
  "service",
  "hygiene",
  "delivery",
  "other",
] as const;
export type ComplaintTypeValue = (typeof COMPLAINT_TYPES)[number];

export const COMPLAINT_TYPE_OPTIONS: {
  id: ComplaintTypeValue;
  label: string;
}[] = [
  { id: "food_quality", label: "کیفیت غذا" },
  { id: "service", label: "خدمات" },
  { id: "hygiene", label: "بهداشت" },
  { id: "delivery", label: "تحویل و ارسال" },
  { id: "other", label: "سایر" },
];

export const complaintTypeLabel = (type: string) =>
  COMPLAINT_TYPE_OPTIONS.find((o) => o.id === type)?.label ?? type;

export const COMPLAINT_STATUSES = [
  "new",
  "in_review",
  "resolved",
  "rejected",
] as const;
export type ComplaintStatusValue = (typeof COMPLAINT_STATUSES)[number];

export const COMPLAINT_STATUS_OPTIONS: {
  id: ComplaintStatusValue;
  label: string;
}[] = [
  { id: "new", label: "جدید" },
  { id: "in_review", label: "در حال بررسی" },
  { id: "resolved", label: "رسیدگی شد" },
  { id: "rejected", label: "رد شد" },
];

export const complaintStatusLabel = (status: string) =>
  COMPLAINT_STATUS_OPTIONS.find((o) => o.id === status)?.label ?? status;

/**
 * Owner-side state machine: `new -> in_review -> resolved | rejected`.
 * `resolved` and `rejected` are terminal — no outgoing transition.
 */
export const complaintAllowedNext: Record<
  ComplaintStatusValue,
  ComplaintStatusValue[]
> = {
  new: ["in_review"],
  in_review: ["resolved", "rejected"],
  resolved: [],
  rejected: [],
};

export const complaintStatusActionLabel: Record<ComplaintStatusValue, string> =
  {
    new: "جدید",
    in_review: "شروع بررسی",
    resolved: "رسیدگی شد",
    rejected: "رد شکایت",
  };

// ------------------------------------------------------- public create

// The public form's schema lives in `public-schema.ts` because it is
// translated (it reads `PublicStrings`). The dashboard's complaints page
// imports this file, so it must never reach the customer dictionaries
// (AGENTS §8.15). Only the types are re-exported here — a type-only export is
// erased at build time and keeps the existing importers compiling unchanged.
export type {
  CreatePublicComplaintInput,
  CreatePublicComplaintValues,
} from "./public-schema";

// ------------------------------------------------------- owner update

export const updateComplaintSchema = z.object({
  complaintId: z
    .string()
    .regex(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
        "شناسه شکایت معتبر نیست"
      ),
  status: z
    .enum(COMPLAINT_STATUSES, { message: "وضعیت معتبر انتخاب کنید" })
    .optional(),
  reply: z
    .string()
    .max(2000, "پاسخ حداکثر ۲۰۰۰ حرف باشد")
    .optional()
    .default(""),
});

export type UpdateComplaintValues = z.infer<typeof updateComplaintSchema>;
export type UpdateComplaintInput = z.input<typeof updateComplaintSchema>;

/** Reply/status form in the owner detail modal — same fields minus the id. */
export const complaintReplySchema = updateComplaintSchema.omit({
  complaintId: true,
});

export type ComplaintReplyValues = z.infer<typeof complaintReplySchema>;
export type ComplaintReplyInput = z.input<typeof complaintReplySchema>;

// ------------------------------------------------------- wire type

export type ComplaintType = {
  id: string;
  type: ComplaintTypeValue;
  status: ComplaintStatusValue;
  text: string;
  contact: string;
  reply: string;
  orderId: string | null;
  slug: string;
  createdAt?: string;
  updatedAt?: string;
};
