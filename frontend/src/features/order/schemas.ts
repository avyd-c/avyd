import { z } from "zod";
import { publicStrings, type PublicStrings } from "@/features/i18n/public-strings";
import { ORDER_TYPES, type OrderTypeCode } from "./constants";
import { isValidTipInput } from "./payment";

/**
 * The backend's mobile-number rule, unchanged: an Iranian `09xxxxxxxxx`. It is
 * the wire contract, not a locale setting, so it is the one string in this file
 * that is not translated — an English menu still orders from an Iranian phone
 * number. The *message* around it is translated, and keeps the same example so
 * the shape is recognisable in every language.
 */
const phoneRegex = /^09\d{9}$/;

/**
 * Checkout validation in the visitor's language.
 *
 * A factory rather than a constant because the messages are part of the public
 * surface: an English menu that rejects a form in Persian reads as broken. The
 * *rules* are identical in every language — only the wording moves.
 *
 * `checkoutSchema` below is the Persian instance of this, kept as a named export
 * so every existing importer keeps compiling unchanged.
 */
export function createCheckoutSchema(
  s: PublicStrings,
  allowedTypes: readonly OrderTypeCode[] = ORDER_TYPES
) {
  // #205: the business config decides which types are on offer. An empty list
  // means "nothing to check out" and the caller renders no form; the enum still
  // has to be constructible, so it falls back to the full set.
  const types = (allowedTypes.length > 0 ? allowedTypes : ORDER_TYPES) as [
    OrderTypeCode,
    ...OrderTypeCode[],
  ];
  return z
    .object({
      type: z.enum(types, {
        error: s.checkout_type_required,
      }),
      table: z.string().max(40, s.checkout_table_too_long),
      customerName: z
        .string()
        .min(2, s.checkout_name_min)
        .max(80, s.checkout_name_too_long),
      customerPhone: z
        .string()
        .refine((v) => !v || phoneRegex.test(v), s.checkout_phone_invalid),
      notes: z.string().max(500, s.checkout_notes_too_long),
      discountCode: z.string().max(40, s.checkout_discount_code_too_long),
      // #309: optional tip. Blank is an absent tip; anything else must be a
      // whole rial amount the server will accept.
      tip: z
        .string()
        .refine((v) => isValidTipInput(v), s.checkout_tip_invalid),
    })
    .refine((v) => v.type !== "dine_in" || v.table?.trim(), {
      message: s.checkout_table_required,
      path: ["table"],
    });
}

/** Persian instance, for callers with no menu language in hand. */
export const checkoutSchema = createCheckoutSchema(publicStrings("fa"));

export type CheckoutValues = z.infer<typeof checkoutSchema>;

/** Cancel-reason validation in the visitor's language. */
export function createCancelOrderSchema(s: PublicStrings) {
  return z.object({
    reason: z.string().max(500, s.track_cancel_reason_too_long),
  });
}

/** Persian instance, for callers with no menu language in hand. */
export const cancelOrderSchema = createCancelOrderSchema(publicStrings("fa"));

export type CancelOrderValues = z.infer<typeof cancelOrderSchema>;
