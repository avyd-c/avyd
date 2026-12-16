import { z } from "zod";

/**
 * The station create/edit form (#203). Bounds mirror the backend DTOs:
 * `name` 1..60 on the trimmed value, `sortOrder` an integer 0..10_000.
 * `isActive` has no default here — the form always holds a boolean.
 */
export const stationSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "نام ایستگاه الزامی است")
    .max(60, "نام ایستگاه حداکثر ۶۰ کاراکتر باشد"),
  isActive: z.boolean(),
  sortOrder: z.coerce
    .number({ error: "ترتیب نمایش باید عدد باشد" })
    .int("ترتیب نمایش باید عدد صحیح باشد")
    .min(0, "ترتیب نمایش نمی‌تواند منفی باشد")
    .max(10_000, "ترتیب نمایش حداکثر ۱۰٬۰۰۰ است"),
});

export type StationValues = z.infer<typeof stationSchema>;
export type StationInput = z.input<typeof stationSchema>;
// Use as: useForm<StationInput, unknown, StationValues>
