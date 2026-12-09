/**
 * The one place in the admin panel that decides how a number looks. Import
 * from here — never inline `toLocaleString("fa-IR")`.
 *
 * Persian digits with "٬" grouping, because that is what a Persian reader
 * expects on read-only surfaces. Same contract as frontend/src/libs/price.ts.
 */

const PRICE_LOCALE = "fa-IR";
const CURRENCY_SUFFIX = " تومان";

/** Printed where there is genuinely no value — never instead of a real zero. */
const MISSING_VALUE = "—";

/**
 * A number for a read-only surface: Persian digits, "٬" grouping.
 * `null` / `undefined` / `NaN` / `Infinity` -> "—". A non-numeric string is
 * echoed verbatim — a value we failed to read is better shown raw than hidden.
 */
export function formatNumber(
  value: number | string | null | undefined,
): string {
  if (value === null || value === undefined) return MISSING_VALUE;
  if (typeof value === "number") {
    return Number.isFinite(value)
      ? value.toLocaleString(PRICE_LOCALE)
      : MISSING_VALUE;
  }
  const numeric = Number(value);
  return Number.isFinite(numeric)
    ? numeric.toLocaleString(PRICE_LOCALE)
    : value;
}

/** `formatNumber` plus the تومان suffix. Same fallbacks, same echo rule. */
export function formatPrice(
  value: number | string | null | undefined,
): string {
  if (value === null || value === undefined) return MISSING_VALUE;
  if (typeof value === "number" && !Number.isFinite(value)) {
    return MISSING_VALUE;
  }
  return `${formatNumber(value)}${CURRENCY_SUFFIX}`;
}
