import { z } from "zod";
import { normalizeIranPhone } from "@/libs/phone";

/**
 * The login phone field accepts what people actually type — `+98…`, `0098…`,
 * `9…`, Persian digits, spaces and dashes — and hands the rest of the flow the
 * canonical `09…` form, because every auth request is keyed by it.
 */
export const phoneSchema = z.object({
  phone: z
    .string()
    .transform(normalizeIranPhone)
    .refine(
      (value) => /^09\d{9}$/.test(value),
      "شماره تلفن معتبر نیست (مثلاً ۰۹۱۲۳۴۵۶۷۸۹ یا +989123456789)"
    ),
});
