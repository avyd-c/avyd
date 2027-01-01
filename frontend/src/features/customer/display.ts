import { formatNumber } from "@/libs/price";

/**
 * Pure display helpers for the customers surface: the avatar initial, and
 * the one-tap contact links (call / WhatsApp) every customer row and profile
 * offers. No JSX, no I/O — safe for vitest.
 */

/** First visible letter of the name (or phone), for the avatar tile. */
export function customerInitial(name: string, phone: string): string {
  const source = (name || phone || "").trim();
  return source ? source.slice(0, 1) : "؟";
}

/** `tel:` href for a stored phone, or null when there is nothing to dial. */
export function customerTelHref(phone: string): string | null {
  const digits = phone.replace(/[^\d+]/g, "");
  return digits ? `tel:${digits}` : null;
}

/**
 * WhatsApp click-to-chat href. Iranian numbers stored as `09…` become the
 * international `989…` form WhatsApp expects; anything already carrying a
 * country code keeps its digits. Null when no usable number exists.
 */
export function customerWhatsappHref(phone: string): string | null {
  const digits = phone.replace(/\D/g, "");
  if (!digits) return null;
  const international = digits.startsWith("0")
    ? `98${digits.slice(1)}`
    : digits;
  return `https://wa.me/${international}`;
}

/**
 * The profile's marketing line. Opting out is recorded («ثبت شده»); not
 * opting out only means nothing was recorded — it must never read as a
 * consent the customer never gave.
 */
export function marketingOptOutLabel(marketingOptOut: boolean): string {
  return marketingOptOut
    ? "عدم دریافت پیام‌های تبلیغاتی: ثبت شده"
    : "عدم دریافت پیام‌های تبلیغاتی: ثبت نشده (به معنی رضایت نیست)";
}

/** «۳ سفارش» / «بدون سفارش» — the row chip, with Persian digits. */
export function ordersCountLabel(count: number): string {
  return count > 0
    ? `${formatNumber(count)} سفارش`
    : "بدون سفارش";
}
