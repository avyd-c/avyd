import { z } from "zod";
import { normalizeIranPhone } from "@/libs/phone";
import { parsePreferencesText } from "./preferences";

/**
 * Customer (CRM) schemas for the dashboard forms.
 *
 * The backend stores one canonical phone form (`09` + 9 digits), so the field
 * folds `+98` / `0098` / Persian digits before validating: the same number
 * typed on a Persian keyboard must not be rejected.
 */
const phoneField = z
  .string()
  .min(1, "شماره موبایل الزامی است")
  .transform(normalizeIranPhone)
  .pipe(
    z
      .string()
      .regex(/^09\d{9}$/, "شماره موبایل معتبر نیست (مثل 09123456789)"),
  );

/**
 * Create and edit share one shape; `id` is present only when editing, which is
 * how the form decides between `POST /customer/create` and `/update`.
 */
export const customerProfileSchema = z.object({
  id: z.string().optional(),
  name: z
    .string()
    .trim()
    .min(2, "نام مشتری حداقل ۲ حرف باشد")
    .max(80, "نام مشتری حداکثر ۸۰ حرف باشد"),
  phone: phoneField,
  marketingOptOut: z.boolean().optional(),
});

export type CustomerProfileValues = z.output<typeof customerProfileSchema>;
export type CustomerProfileInput = z.input<typeof customerProfileSchema>;
// Use as: useForm<CustomerProfileInput, unknown, CustomerProfileValues>

/**
 * Which customer route the profile form hits: an id means
 * `POST /customer/update`, no id means `POST /customer/create`. The create
 * form's default value is the empty string, so truthiness is the switch, and
 * the update branch carries the narrowed id (never an `as string`).
 */
export function customerProfileMode(
  id?: string,
): { mode: "update"; id: string } | { mode: "create" } {
  return id ? { mode: "update", id } : { mode: "create" };
}

/** The notes tab: a plain note plus the JSON preferences editor. */
export const customerNotesSchema = z.object({
  notes: z.string().max(1000, "یادداشت حداکثر ۱۰۰۰ حرف باشد"),
  preferences: z
    .string()
    .refine(
      (value) => parsePreferencesText(value).ok,
      "تنظیمات باید یک شیء JSON معتبر باشد",
    ),
});

export type CustomerNotesValues = z.output<typeof customerNotesSchema>;
export type CustomerNotesInput = z.input<typeof customerNotesSchema>;
// Use as: useForm<CustomerNotesInput, unknown, CustomerNotesValues>
