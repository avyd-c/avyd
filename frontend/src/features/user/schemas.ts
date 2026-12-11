import { z } from "zod";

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

/**
 * `File` for a fresh upload, a repo-relative path for a gallery pick (#28).
 * `""` and `undefined` keep the current logo — the user thunk drops blank
 * strings before building FormData. A wrong type gets a Persian message.
 */
const logoSchema = z
  .union([z.file(), z.string()], { error: "لوگو معتبر نیست" })
  .optional();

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
  fullAddress: z.string().optional(),
  location: z.tuple([z.number(), z.number()]).optional(),
  instagramHandle: z.string().optional().or(z.literal("")),
  telegramHandle: z.string().optional().or(z.literal("")),
  menuLanguages: z.array(z.string()).optional(),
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
  fullAddress: z.string().optional(),
  location: z.tuple([z.number(), z.number()]).optional(),
  instagramHandle: z.string().optional().or(z.literal("")),
  telegramHandle: z.string().optional().or(z.literal("")),
  menuLanguages: z.array(z.string()).optional(),
});

export type ProfileValues = z.infer<typeof profileSchema>;
export type ChangePasswordValues = z.infer<typeof changePasswordSchema>;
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
