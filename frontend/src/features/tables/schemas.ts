import z from "zod";
import { combineDateTime } from "./datetime";
import { isValidWindow } from "./reservation";
import { RESERVATION_STATUSES } from "./types";

/**
 * The dining-room forms' client contract (#279, backend #277/#278).
 *
 * Every field mirrors the backend DTO exactly (whitelist + forbidNonWhitelisted):
 * numbers are coerced because a form control is always a string, and the date
 * pair is stored as the Jalali picker's noon ISO plus a separate `HH:mm`; the
 * payload mappers in `payloads.ts` combine them into one instant.
 *
 * Each schema exports both shapes with the usage comment:
 * `useForm<XInput, unknown, XValues>`.
 */

/** Mirrors `MAX_TABLE_CAPACITY` of the backend DTO. */
export const TABLE_CAPACITY_MAX = 1_000_000;

// ------------------------------------------------------------------- tables

export const tableFormSchema = z.object({
  label: z
    .string()
    .trim()
    .min(1, "شماره یا نام میز را وارد کنید")
    .max(40, "نام میز حداکثر ۴۰ حرف باشد"),
  capacity: z.coerce
    .number({ message: "ظرفیت میز را عددی وارد کنید" })
    .int("ظرفیت باید عدد صحیح باشد")
    .min(1, "ظرفیت حداقل ۱ نفر است")
    .max(TABLE_CAPACITY_MAX, "ظرفیت بیش از حد مجاز است"),
  /** `""` = no section; the payload mapper omits it on create and sends null on update. */
  floorSectionId: z.string().optional().default(""),
  isActive: z.boolean().default(true),
});

export type TableFormValues = z.output<typeof tableFormSchema>;
export type TableFormInput = z.input<typeof tableFormSchema>;
// Use as: useForm<TableFormInput, unknown, TableFormValues>

// ----------------------------------------------------------- floor sections

export const floorSectionFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "نام بخش سالن را وارد کنید")
    .max(80, "نام بخش حداکثر ۸۰ حرف باشد"),
  sortOrder: z.coerce
    .number({ message: "ترتیب نمایش را عددی وارد کنید" })
    .int("ترتیب نمایش باید عدد صحیح باشد")
    .min(0, "ترتیب نمایش منفی نمی‌شود")
    .default(0),
});

export type FloorSectionFormValues = z.output<typeof floorSectionFormSchema>;
export type FloorSectionFormInput = z.input<typeof floorSectionFormSchema>;

// ------------------------------------------------------------- reservations

export const reservationFormSchema = z
  .object({
    tableId: z.string().min(1, "میز را انتخاب کنید"),
    customerName: z
      .string()
      .trim()
      .min(1, "نام مشتری را وارد کنید")
      .max(80, "نام مشتری حداکثر ۸۰ حرف باشد"),
    customerPhone: z
      .string()
      .trim()
      .max(20, "شماره تلفن حداکثر ۲۰ رقم باشد")
      .optional()
      .default(""),
    startsAtDate: z.string().min(1, "تاریخ شروع را انتخاب کنید"),
    startsAtTime: z.string().min(1, "ساعت شروع را وارد کنید"),
    endsAtDate: z.string().min(1, "تاریخ پایان را انتخاب کنید"),
    endsAtTime: z.string().min(1, "ساعت پایان را وارد کنید"),
    partySize: z.coerce
      .number({ message: "تعداد مهمانان را عددی وارد کنید" })
      .int("تعداد مهمانان باید عدد صحیح باشد")
      .min(1, "تعداد مهمانان حداقل ۱ نفر است")
      .max(TABLE_CAPACITY_MAX, "تعداد مهمانان بیش از حد مجاز است"),
    notes: z
      .string()
      .max(500, "یادداشت حداکثر ۵۰۰ حرف باشد")
      .optional()
      .default(""),
    /** Edit only: the create DTO has no status; a new booking is `pending`. */
    status: z.enum(RESERVATION_STATUSES).optional(),
  })
  .superRefine((values, ctx) => {
    const startsAt = combineDateTime(values.startsAtDate, values.startsAtTime);
    const endsAt = combineDateTime(values.endsAtDate, values.endsAtTime);
    if (!startsAt || !endsAt || !isValidWindow(startsAt, endsAt)) {
      ctx.addIssue({
        code: "custom",
        path: ["endsAtTime"],
        message: "زمان پایان باید بعد از زمان شروع باشد",
      });
    }
  });

export type ReservationFormValues = z.output<typeof reservationFormSchema>;
export type ReservationFormInput = z.input<typeof reservationFormSchema>;

// ----------------------------------------------------------------- waitlist

export const waitlistFormSchema = z.object({
  customerName: z
    .string()
    .trim()
    .min(1, "نام مشتری را وارد کنید")
    .max(80, "نام مشتری حداکثر ۸۰ حرف باشد"),
  customerPhone: z
    .string()
    .trim()
    .max(20, "شماره تلفن حداکثر ۲۰ رقم باشد")
    .optional()
    .default(""),
  partySize: z.coerce
    .number({ message: "تعداد مهمانان را عددی وارد کنید" })
    .int("تعداد مهمانان باید عدد صحیح باشد")
    .min(1, "تعداد مهمانان حداقل ۱ نفر است")
    .max(TABLE_CAPACITY_MAX, "تعداد مهمانان بیش از حد مجاز است"),
  notes: z
    .string()
    .max(500, "یادداشت حداکثر ۵۰۰ حرف باشد")
    .optional()
    .default(""),
});

export type WaitlistFormValues = z.output<typeof waitlistFormSchema>;
export type WaitlistFormInput = z.input<typeof waitlistFormSchema>;
