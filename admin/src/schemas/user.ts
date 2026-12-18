import { z } from "zod";
import {
  DEACTIVATION_REASON_MAX_LENGTH,
  DEACTIVATION_REASON_TOO_LONG_MESSAGE,
} from "@/libs/deactivation-reason";

// Re-ported from frontend/src/features/user/schemas.ts so the admin panel
// keeps the same wire-validated shape as the user's own edit form. Keep
// these values in sync with backend's BUSINESS_TYPES / WORKING_DAYS.

export const businessTypes = [
  { value: "cafe", label: "کافه" },
  { value: "restaurant", label: "رستوران" },
  { value: "fast_food", label: "فست فود" },
  { value: "bakery", label: "نانوایی / شیرینی‌پزی" },
  { value: "other", label: "سایر" },
];

const businessTypeValues = businessTypes.map((b) => b.value) as [
  "cafe",
  "restaurant",
  "fast_food",
  "bakery",
  "other",
];

export const workingDaysOptions = [
  { value: "sat", label: "شنبه" },
  { value: "sun", label: "یکشنبه" },
  { value: "mon", label: "دوشنبه" },
  { value: "tue", label: "سه‌شنبه" },
  { value: "wed", label: "چهارشنبه" },
  { value: "thu", label: "پنجشنبه" },
  { value: "fri", label: "جمعه" },
];

const workingDayValues = workingDaysOptions.map((day) => day.value) as [
  "sat",
  "sun",
  "mon",
  "tue",
  "wed",
  "thu",
  "fri",
];

export const orderingMethods = [
  { value: "qr", label: "QR کد" },
  { value: "online", label: "آنلاین" },
  { value: "dine_in", label: "حضوری" },
  { value: "takeaway", label: "بیرون‌بر" },
  { value: "delivery", label: "ارسال" },
];

const orderingMethodValues = orderingMethods.map((m) => m.value) as [
  "qr",
  "online",
  "dine_in",
  "takeaway",
  "delivery",
];

export const paymentMethods = [
  { value: "cash", label: "نقدی" },
  { value: "card", label: "کارت" },
  { value: "online", label: "آنلاین" },
  { value: "wallet", label: "کیف پول" },
];

const paymentMethodValues = paymentMethods.map((m) => m.value) as [
  "cash",
  "card",
  "online",
  "wallet",
];

/**
 * One day's opening range, `HH:MM-HH:MM` (24-hour, zero padded) — the exact
 * shape the backend's `WorkingHoursDto` accepts. Exported so the DTO mapping
 * in `libs/user-detail.ts` can drop legacy stored values the backend would
 * now reject with a 400.
 */
export const WORKING_HOURS_RANGE =
  /^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/;

export const WORKING_HOURS_INVALID_MESSAGE =
  "ساعت کاری باید به شکل HH:MM-HH:MM باشد (مثلاً 09:00-18:00)";

/**
 * Persian (۰-۹) and Arabic-Indic (٠-٩) digits typed on a phone keyboard ->
 * Latin. Trims too, so a pasted number with spaces still validates.
 */
export function normalizePhoneDigits(value: string): string {
  return value
    .trim()
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

/** `z.preprocess` adapter: normalize strings, pass the rest through. */
export function normalizePhoneDigitsPreprocess(value: unknown): unknown {
  return typeof value === "string" ? normalizePhoneDigits(value) : value;
}

function blankToUndefined(value: unknown): unknown {
  return typeof value === "string" && value.trim() === "" ? undefined : value;
}

export const editUserSchema = z.object({
  name: z.string().min(3, "نام کامل باید حداقل ۳ کاراکتر باشد"),
  email: z.preprocess(blankToUndefined, z.string().email("ایمیل معتبر نیست").optional()),
  phonenumber: z.preprocess(
    normalizePhoneDigitsPreprocess,
    z.string().regex(/^09\d{9}$/, "شماره تلفن معتبر نیست (باید با 09 شروع شود)"),
  ),
  province: z.preprocess(blankToUndefined, z.string().optional()),
  city: z.preprocess(blankToUndefined, z.string().optional()),
  logo: z.file().optional().or(z.literal("")),
  businessName: z.preprocess(
    blankToUndefined,
    z.string().min(3, "نام کسب‌وکار باید حداقل ۳ کاراکتر باشد").optional(),
  ),
  businessType: z
    .enum(businessTypeValues)
    .refine((val) => !!val, { message: "لطفاً نوع کسب‌وکار را انتخاب کنید" })
    .optional(),
  seatingCapacity: z.preprocess((v) => {
    if (v === "" || v === null || v === undefined) return undefined;
    const n = Number(v);
    return Number.isNaN(n) ? undefined : n;
  }, z.number().int("ظرفیت باید عدد صحیح باشد").positive("ظرفیت باید بزرگ‌تر از صفر باشد").optional()),
  workingDays: z.array(z.enum(workingDayValues)).optional(),
  fullAddress: z.preprocess(blankToUndefined, z.string().optional()),
  location: z.tuple([z.number(), z.number()]).optional(),
  instagramHandle: z.preprocess(blankToUndefined, z.string().optional().or(z.literal(""))),
  telegramHandle: z.preprocess(blankToUndefined, z.string().optional().or(z.literal(""))),
  menuLanguages: z.array(z.string()).optional(),
  ordering_methods: z.array(z.enum(orderingMethodValues)).optional(),
  payment_methods: z.array(z.enum(paymentMethodValues)).optional(),
  workingHours: z
    .record(
      z.string(),
      z.string().regex(WORKING_HOURS_RANGE, WORKING_HOURS_INVALID_MESSAGE),
    )
    .optional(),
  established_date: z.preprocess(blankToUndefined, z.string().optional().nullable()),
  business_license_number: z.preprocess(blankToUndefined, z.string().optional()),
  tax_id: z.preprocess(blankToUndefined, z.string().optional()),
  role: z.enum(["user", "admin"]).optional(),
  isActive: z.boolean().optional(),
  // Required only when an active user is flipped to inactive (issue #218);
  // that transition needs the original isActive, so the check lives in the
  // edit form, not here. This only enforces the shared 500-char wire bound.
  reason: z
    .string()
    .trim()
    .max(DEACTIVATION_REASON_MAX_LENGTH, DEACTIVATION_REASON_TOO_LONG_MESSAGE)
    .optional(),
  currentPlan: z.preprocess(blankToUndefined, z.string().optional()),
  subscriptionStartDate: z.preprocess(blankToUndefined, z.string().optional().nullable()),
  subscriptionEndDate: z.preprocess(blankToUndefined, z.string().optional().nullable()),
});

export type editUserValues = z.infer<typeof editUserSchema>;
export type editUserInput = z.input<typeof editUserSchema>;

export const menuLanguageOptions = [
  { value: "fa", label: "فارسی" },
  { value: "en", label: "انگلیسی" },
  { value: "ar", label: "عربی" },
];

export function roleLabel(role: string): string {
  if (role === "admin") return "ادمین";
  if (role === "user") return "کاربر";
  return role;
}