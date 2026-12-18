import { z } from "zod";
import { normalizePhoneDigitsPreprocess } from "./user";

// Same wire rules as the backend loginDto: phonenumber /^09\d{9}$/ after the
// backend-side digit normalization, password NotEmpty. Messages are Persian,
// matching the dashboard language.
export const loginSchema = z.object({
  phonenumber: z.preprocess(
    normalizePhoneDigitsPreprocess,
    z.string().regex(/^09\d{9}$/, "شماره موبایل معتبر نیست (مثل 09123456789)"),
  ),
  password: z.string().min(1, "رمز عبور الزامی است"),
});

export type LoginValues = z.infer<typeof loginSchema>;
export type LoginInput = z.input<typeof loginSchema>;
