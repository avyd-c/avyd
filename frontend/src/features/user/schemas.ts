import { z } from "zod";
import { parsePercentInput } from "./rates";

/**
 * Convert Persian (۰-۹) and Arabic-Indic (٠-٩) digits to Latin (0-9).
 * A Persian keyboard produces Persian digits, which `/^09\d{9}$/` rejects
 * because `\d` only matches ASCII 0-9 without the `u` flag.
 */
export function normalizePhoneDigits(value: string): string {
  return value.replace(/[۰-۹]/g, (d) =>
    String(d.charCodeAt(0) - 0x06f0)
  ).replace(/[٠-٩]/g, (d) =>
    String(d.charCodeAt(0) - 0x0660)
  );
}

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().optional(),
    newPassword: z.string().min(8, "رمز عبور جدید باید حداقل ۸ کاراکتر باشد"),
    confirmPassword: z.string().min(8, "تکرار رمز عبور الزامی است"),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    path: ["confirmPassword"],
    message: "رمز عبور جدید با تکرار آن یکسان نیست",
  });

/**
 * The forgot-password step of `ChangePasswordForm` (#367). It renders only the
 * new password - the OTP boxes have their own form in `ValidationOtp` - so it
 * must not be validated by `changePasswordSchema`, which would demand the
 * invisible `confirmPassword` and block the step.
 */
export const forgotPasswordSchema = z.object({
  newPassword: z.string().min(8, "رمز عبور جدید باید حداقل ۸ کاراکتر باشد"),
});

export const profileSchema = z.object({
  name: z.string().min(3, "نام کامل باید حداقل ۳ کاراکتر باشد"),
  email: z.string().email("ایمیل معتبر نیست").optional(),
  phonenumber: z
    .string()
    .transform(normalizePhoneDigits)
    .pipe(z.string().regex(/^09\d{9}$/, "شماره تلفن معتبر نیست (باید با 09 شروع شود)")),
});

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
  "other"
];

// ترتیب هفتهٔ فارسی: شنبه تا جمعه — the same order the backend's `WORKING_DAYS`.
export const workingDaysOptions = [
  { value: "sat", label: "شنبه" },
  { value: "sun", label: "یکشنبه" },
  { value: "mon", label: "دوشنبه" },
  { value: "tue", label: "سه‌شنبه" },
  { value: "wed", label: "چهارشنبه" },
  { value: "thu", label: "پنجشنبه" },
  { value: "fri", label: "جمعه" },
];

export const workingDayValues = workingDaysOptions.map((day) => day.value) as [
  "sat",
  "sun",
  "mon",
  "tue",
  "wed",
  "thu",
  "fri"
];

export type WorkingDay = (typeof workingDayValues)[number];

// Same closed vocabularies as the backend's ORDERING_METHODS / PAYMENT_METHODS
// (`user.constants.ts`) and the admin panel's copy of this schema. Declared once
// here and shared by `businessSchema` and `editUserSchema` below.
export const orderingMethods = [
  { value: "qr", label: "QR کد" },
  { value: "online", label: "آنلاین" },
  { value: "dine_in", label: "حضوری" },
  { value: "takeaway", label: "بیرون‌بر" },
  { value: "delivery", label: "ارسال" },
];

export const orderingMethodValues = orderingMethods.map((m) => m.value) as [
  "qr",
  "online",
  "dine_in",
  "takeaway",
  "delivery"
];

export const paymentMethods = [
  { value: "cash", label: "نقدی" },
  { value: "card", label: "کارت" },
  { value: "online", label: "آنلاین" },
  { value: "wallet", label: "کیف پول" },
];

export const paymentMethodValues = paymentMethods.map((m) => m.value) as [
  "cash",
  "card",
  "online",
  "wallet"
];

/**
 * One day's opening range, `HH:MM-HH:MM` 24-hour zero-padded.
 *
 * Mirrors `WORKING_HOURS_RANGE` in `backend/src/user/dto/update-user-info.dto.ts`:
 * a range where the opening time is later than the closing one crosses
 * midnight (`18:00-02:00`) and is valid; the DTO pins the format only.
 */
export const WORKING_HOURS_RANGE =
  /^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Per-day opening range. A blank value means "closed for the form's purposes":
 * the backend transforms blanks to absent, so only filled days are validated.
 */
const workingHoursRange = z
  .string()
  .refine((value) => value === "" || WORKING_HOURS_RANGE.test(value), {
    message: "ساعت کاری معتبر نیست (مثلاً 09:00-18:00)",
  });

export const workingHoursSchema = z
  .record(z.string(), workingHoursRange)
  .superRefine((value, ctx) => {
    if (!value) return;
    for (const day of Object.keys(value)) {
      if (!(workingDayValues as readonly string[]).includes(day)) {
        ctx.addIssue({
          code: "custom",
          message: "روز کاری نامعتبر است",
          path: [day],
        });
      }
    }
  })
  .optional();

/**
 * `File` for a fresh upload, a repo-relative path for a gallery pick (#28).
 * `""` and `undefined` keep the current logo — the user thunk drops blank
 * strings before building FormData. A wrong type gets a Persian message.
 */
const logoSchema = z
  .union([z.file(), z.string()], { error: "لوگو معتبر نیست" })
  .optional();

/**
 * A tenant rate control in percent (#309/#312). The stored field is basis
 * points; the form shows a percent and `BusinessForm` converts on submit with
 * `percentToBasisPoints`. Blank is valid and means "do not touch the stored
 * rate" - never send it as "" (the backend coerces that to 0 and clears it).
 */
const percentRateSchema = z
  .union([z.string(), z.number()])
  .optional()
  .refine((value) => parsePercentInput(value) !== null, {
    message: "درصد باید عددی بین ۰ و ۱۰۰ باشد",
  });

export const businessSchema = z.object({
  province: z.string().optional(),
  city: z.string().optional(),
  logo: logoSchema,
  businessName: z
    .string()
    .min(3, "نام کسب‌وکار باید حداقل ۳ کاراکتر باشد")
    .optional(),
  businessType: z
    .enum(businessTypeValues)
    .refine((val) => !!val, { message: "لطفاً نوع کسب‌وکار را انتخاب کنید" })
    .optional(),
  seatingCapacity: z
    .coerce.number()
    .int("ظرفیت باید عدد صحیح باشد")
    .positive("ظرفیت باید بزرگ‌تر از صفر باشد")
    .optional(),
  workingDays: z.array(z.enum(workingDayValues)).optional(),
  workingHours: workingHoursSchema,
  ordering_methods: z.array(z.enum(orderingMethodValues)).optional(),
  payment_methods: z.array(z.enum(paymentMethodValues)).optional(),
  fullAddress: z.string().optional(),
  location: z.tuple([z.number(), z.number()]).optional(),
  instagramHandle: z.string().optional().or(z.literal("")),
  telegramHandle: z.string().optional().or(z.literal("")),
  menuLanguages: z.array(z.string()).optional(),
  serviceChargeRate: percentRateSchema,
  taxRate: percentRateSchema,
});

export const otpSchema = z.string().length(6, "کد را درست وارد کنید.");

/** The 6-box OTP form (`features/user/forms/ValidationOtp.tsx`). */
export const validationOtpSchema = z.object({
  otp: otpSchema,
});

export const editUserSchema = z.object({
  name: z.string().min(3, "نام کامل باید حداقل ۳ کاراکتر باشد"),
  email: z.string().email("ایمیل معتبر نیست").optional(),
  phonenumber: z
    .string()
    .regex(/^09\d{9}$/, "شماره تلفن معتبر نیست (باید با 09 شروع شود)"),
  province: z.string().optional(),
  city: z.string().optional(),
  logo: logoSchema,
  businessName: z
    .string()
    .min(3, "نام کسب‌وکار باید حداقل ۳ کاراکتر باشد")
    .optional(),
  businessType: z
    .enum(businessTypeValues)
    .refine((val) => !!val, { message: "لطفاً نوع کسب‌وکار را انتخاب کنید" })
    .optional(),
  seatingCapacity: z
    .coerce.number()
    .int("ظرفیت باید عدد صحیح باشد")
    .positive("ظرفیت باید بزرگ‌تر از صفر باشد")
    .optional(),
  workingDays: z.array(z.enum(workingDayValues)).optional(),
  workingHours: workingHoursSchema,
  ordering_methods: z.array(z.enum(orderingMethodValues)).optional(),
  payment_methods: z.array(z.enum(paymentMethodValues)).optional(),
  fullAddress: z.string().optional(),
  location: z.tuple([z.number(), z.number()]).optional(),
  instagramHandle: z.string().optional().or(z.literal("")),
  telegramHandle: z.string().optional().or(z.literal("")),
  menuLanguages: z.array(z.string()).optional(),
});

export type ProfileValues = z.infer<typeof profileSchema>;
export type ChangePasswordValues = z.infer<typeof changePasswordSchema>;
export type ForgotPasswordValues = z.infer<typeof forgotPasswordSchema>;
export type ValidationOtpValues = z.infer<typeof validationOtpSchema>;
export type BusinessValues = z.infer<typeof businessSchema>;
export type editUserValues = z.infer<typeof editUserSchema>;
export type OtpValues = z.infer<typeof otpSchema>;

// Input types (raw form values before zod coercion). `seatingCapacity` is a
// `z.coerce.number()` fed by `NumericField`, so the form's value type and the
// schema's output type are not the same shape.
// Use as: useForm<BusinessInput, unknown, BusinessValues>
export type BusinessInput = z.input<typeof businessSchema>;
export type editUserInput = z.input<typeof editUserSchema>;

/**
 * What `updateBusinessInfo` sends: the form's `BusinessValues` with the two
 * percent controls already converted to basis points (#312). Blank controls
 * are `undefined` and therefore dropped from the multipart body.
 */
export type BusinessPayload = Omit<
  BusinessValues,
  "serviceChargeRate" | "taxRate"
> & {
  serviceChargeRate?: number;
  taxRate?: number;
};
