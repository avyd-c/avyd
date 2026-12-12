import z from "zod";
import { COMPLAINT_TYPES } from "./schemas";
import { complaintValidationMessages } from "./messages";

/**
 * Public complaint form schema in the menu's language (#122).
 *
 * PUBLIC-ONLY MODULE: this file reads `PublicStrings` (through `messages.ts`),
 * so it must never be imported from `schemas.ts` (the dashboard's complaints
 * page imports that). `frontend/AGENTS.md` §8.15 forbids the dashboard from
 * pulling the customer dictionaries into its bundle; `schemas.ts` re-exports
 * only the *types* from here, which TypeScript erases.
 *
 * A factory rather than a constant because the messages are part of the public
 * surface: the labels already come from `usePublicStrings()`, so an English
 * menu must not reject the form in Persian. The *rules* are identical in every
 * language; only the wording moves with `lang`.
 */
export function createPublicComplaintSchema(lang: string | null | undefined) {
  const messages = complaintValidationMessages(lang);
  return z.object({
    slug: z.string().min(1, messages.slug_required),
    type: z.enum(COMPLAINT_TYPES, { message: messages.type_required }),
    text: z
      .string()
      .min(10, messages.text_min)
      .max(2000, messages.text_max),
    contact: z
      .string()
      .max(100, messages.contact_max)
      .optional()
      .default(""),
    orderId: z
      .string()
      .refine(
        (v) =>
          v === "" ||
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
            v,
          ),
        messages.order_id_invalid,
      )
      .optional()
      .default(""),
  });
}

export type CreatePublicComplaintSchema = ReturnType<
  typeof createPublicComplaintSchema
>;
export type CreatePublicComplaintValues = z.infer<
  CreatePublicComplaintSchema
>;
export type CreatePublicComplaintInput = z.input<
  CreatePublicComplaintSchema
>;
