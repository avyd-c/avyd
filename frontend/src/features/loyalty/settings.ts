import { z } from "zod";
import { normalizeDigits } from "@/libs/price";
import {
  basisPointsToPercent,
  parsePercentInput,
  percentToBasisPoints,
} from "@/features/user/rates";

/**
 * The owner's loyalty config (#324) on the client.
 *
 * PURE BY DESIGN: the schema validates the form, `loyaltySettingsDefaults`
 * maps the stored user row into it and `buildLoyaltyPayload` produces the exact
 * multipart body for `POST /user/update`. The backend DTO
 * (`UpdateUserInfoDto`) bounds every value, so these bounds are copied from it
 * and never invented here.
 */

/** `UpdateUserInfoDto` bounds for the three numeric settings. */
export const LOYALTY_EARN_RATE_MAX_BP = 10_000;
export const LOYALTY_REDEMPTION_VALUE_MAX = 1_000_000;
export const LOYALTY_EXPIRY_DAYS_MAX = 3650;

/**
 * Read an integer control:
 * - blank / absent → `undefined` ("not sent": the stored value survives),
 * - a whole number inside `[min, max]` → the number,
 * - anything else → `null` (the schema's Persian error).
 *
 * Persian and Arabic-Indic digits are read like Latin ones, because a Persian
 * keyboard is the default here.
 */
export function parseBoundedIntInput(
  value: string | number | null | undefined,
  min: number,
  max: number,
): number | undefined | null {
  if (value === null || value === undefined) return undefined;
  const raw = String(value).trim();
  if (raw === "") return undefined;
  const text = normalizeDigits(raw);
  if (text === "") return null;
  const n = Number(text);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
}

const earnRateField = z
  .union([z.string(), z.number()])
  .optional()
  .refine((value) => parsePercentInput(value) !== null, {
    message: "درصد کسب امتیاز باید عددی بین ۰ و ۱۰۰ باشد",
  });

const redemptionValueField = z
  .union([z.string(), z.number()])
  .optional()
  .refine(
    (value) =>
      parseBoundedIntInput(value, 0, LOYALTY_REDEMPTION_VALUE_MAX) !== null,
    { message: "ارزش هر امتیاز باید عددی بین ۰ تا ۱٬۰۰۰٬۰۰۰ تومان باشد" },
  );

const expiryDaysField = z
  .union([z.string(), z.number()])
  .optional()
  .refine(
    (value) => parseBoundedIntInput(value, 0, LOYALTY_EXPIRY_DAYS_MAX) !== null,
    { message: "مدت اعتبار باید عددی بین ۰ تا ۳۶۵۰ روز باشد" },
  );

export const loyaltySettingsSchema = z.object({
  /** Multipart sends `'true'`/`'false'`; the checkbox holds a real boolean. */
  loyaltyEnabled: z.boolean(),
  /** Percent in the control, basis points on the wire (100 = 1%). */
  loyaltyEarnRate: earnRateField,
  /** Toman per point, integer. */
  loyaltyRedemptionValue: redemptionValueField,
  /** Days a point stays valid; 0 means it never expires. */
  loyaltyExpiryDays: expiryDaysField,
});

export type LoyaltySettingsInput = z.input<typeof loyaltySettingsSchema>;
export type LoyaltySettingsValues = z.output<typeof loyaltySettingsSchema>;

/** The loyalty fields the user row carries (all optional on an old session). */
export interface StoredLoyaltySettings {
  loyaltyEnabled?: boolean;
  loyaltyEarnRate?: number;
  loyaltyRedemptionValue?: number;
  loyaltyExpiryDays?: number;
}

/**
 * The stored row → the form's initial values. A field the row never set stays
 * blank, which `buildLoyaltyPayload` omits, so saving the enabled switch alone
 * never clears the stored rate.
 */
export function loyaltySettingsDefaults(
  settings?: StoredLoyaltySettings | null,
): LoyaltySettingsInput {
  return {
    loyaltyEnabled: settings?.loyaltyEnabled === true,
    loyaltyEarnRate: basisPointsToPercent(settings?.loyaltyEarnRate),
    loyaltyRedemptionValue:
      typeof settings?.loyaltyRedemptionValue === "number"
        ? settings.loyaltyRedemptionValue
        : undefined,
    loyaltyExpiryDays:
      typeof settings?.loyaltyExpiryDays === "number"
        ? settings.loyaltyExpiryDays
        : undefined,
  };
}

/** The exact `POST /user/update` body for the loyalty form. */
export interface LoyaltyPayload {
  loyaltyEnabled: boolean;
  loyaltyEarnRate?: number;
  loyaltyRedemptionValue?: number;
  loyaltyExpiryDays?: number;
}

/**
 * Validated form values → the wire. Blank numerics are omitted (never sent as
 * `""`, which the backend would coerce to 0 and clear the stored value);
 * `0` is a real value and is kept. The enabled switch is always sent: a
 * checkbox is never "untouched".
 */
export function buildLoyaltyPayload(
  values: LoyaltySettingsValues,
): LoyaltyPayload {
  const earnRate = percentToBasisPoints(values.loyaltyEarnRate);
  const redemptionValue = parseBoundedIntInput(
    values.loyaltyRedemptionValue,
    0,
    LOYALTY_REDEMPTION_VALUE_MAX,
  );
  const expiryDays = parseBoundedIntInput(
    values.loyaltyExpiryDays,
    0,
    LOYALTY_EXPIRY_DAYS_MAX,
  );
  return {
    loyaltyEnabled: values.loyaltyEnabled === true,
    ...(earnRate !== undefined ? { loyaltyEarnRate: earnRate } : {}),
    ...(typeof redemptionValue === "number"
      ? { loyaltyRedemptionValue: redemptionValue }
      : {}),
    ...(typeof expiryDays === "number"
      ? { loyaltyExpiryDays: expiryDays }
      : {}),
  };
}
