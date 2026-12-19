/**
 * The one place in the app that decides how a number looks. Import from here —
 * never inline a second formatter (`toLocaleString("fa-IR")`, a hand-rolled
 * digit map, a `+ " تومان"`).
 *
 * LOCALE DECISION — `PRICE_LOCALE = "fa-IR"`: every value the user only *reads*
 * (tables, cards, modals, prices) goes through `Intl` and is printed in Persian
 * digits with "٬" as the thousands separator, because that is what a Persian
 * reader expects.
 *
 * THE DELIBERATE ASYMMETRY: inside an *editable* field (`PriceField`,
 * `NumericField`) the same value is shown in LATIN digits with a Latin ","
 * instead, via `formatGroupedInput`. Re-substituting Persian digits on every
 * keystroke moves the caret, so editing breaks — the user types one digit and
 * the cursor jumps to another position. Inputs are also the only place a value
 * has to be parsed back, and a Latin-only string is what `parseNumericInput` and
 * the backend's multipart coercion can both read. Hence: Latin while editing,
 * Persian on read-only surfaces. This asymmetry is intentional — do not "fix"
 * it by formatting editable values with `PRICE_LOCALE`.
 *
 * THE `*For(lang, …)` VARIANTS: `PRICE_LOCALE` above stays the dashboard's
 * Persian default — the owner UI is Persian by design. The public pages follow
 * the *menu's* language instead, so a menu in `en`/`ar`/`tr` shows its prices in
 * that language's digits and separators through `PUBLIC_PRICE_LOCALES` +
 * `formatNumberFor` / `formatPriceFor`. Same `Intl` mechanism, one extra lookup
 * table: there is still exactly one place in the app that decides how a number
 * looks, and no component ever calls `toLocaleString` itself.
 */
export const PRICE_LOCALE = "fa-IR";

/**
 * Chart axis labels deliberately stay in LATIN digits — a narrow axis reads
 * better that way — so they need their own pinned locale rather than
 * `PRICE_LOCALE`. Exported here so this module remains the single place a
 * number-formatting locale is decided, instead of a literal in a component.
 */
export const CHART_LOCALE = "en-US";

/** Trailing unit for money. Starts with a space so callers can just append it. */
export const CURRENCY_SUFFIX = " تومان";

/** One language's money formatting: digits/separators plus the trailing unit. */
export interface PublicPriceLocale {
  /** `Intl` locale for a read-only, non-editable surface. */
  locale: string;
  /** Trailing currency unit; starts with a space so callers can just append it. */
  currency: string;
}

/**
 * The per-language table behind `formatNumberFor` / `formatPriceFor`, keyed by
 * the menu language codes from `features/menu/languages.ts`.
 *
 * Persian digits with "٬" for `fa`, Latin with "," for `en` and `tr`,
 * Arabic-Indic for `ar` — each is what a reader of that language expects. The
 * unit stays "تومان"/"Toman" in every column: the price *is* toman, and the
 * suffix is the one thing that must not be localised away, because the backend
 * prices are always toman regardless of the menu language.
 *
 * Keyed loosely (`Record<string, …>`) rather than by `MenuLanguageCode` on
 * purpose — this is a `libs/` module and must not depend on `features/`; the
 * caller's `lang` is a plain string off the wire either way.
 */
export const PUBLIC_PRICE_LOCALES: Record<string, PublicPriceLocale> = {
  fa: { locale: "fa-IR", currency: " تومان" },
  en: { locale: "en-US", currency: " Toman" },
  ar: { locale: "ar-EG", currency: " تومان" },
  tr: { locale: "tr-TR", currency: " Toman" },
};

/** Unknown, empty or absent language falls back to Persian, like the strings. */
function publicPriceLocale(lang: string | null | undefined): PublicPriceLocale {
  return (lang && PUBLIC_PRICE_LOCALES[lang]) || PUBLIC_PRICE_LOCALES.fa;
}

/**
 * `Intl` locale for a menu language — used by the order pages for dates and
 * relative times, so a date reads in the same language as the price beside it.
 */
export function publicLocaleFor(lang: string | null | undefined): string {
  return publicPriceLocale(lang).locale;
}

/** Printed where there is genuinely no value — never instead of a real zero. */
const MISSING_VALUE = "—";

/** First code point of the Latin digits 0-9. */
const LATIN_ZERO = 0x30;
/** First code point of the Persian digits ۰-۹. */
const PERSIAN_ZERO = 0x06f0;
/** First code point of the Arabic-Indic digits ٠-٩. */
const ARABIC_INDIC_ZERO = 0x0660;
/** The only decimal point and the only group separator we emit ourselves. */
const DECIMAL_POINT = ".";
const GROUP_SEPARATOR = ",";
/**
 * U+066B ARABIC DECIMAL SEPARATOR ("٫"). Persian keyboards and existing
 * placeholders (`"مثلاً ۲ یا ‎-۱٫۵"` in AdjustForm) write decimals with it, so it
 * has to be read as a decimal point — dropping it would turn "-۱٫۵" into "-15".
 * U+066C ARABIC THOUSANDS SEPARATOR ("٬") stays a separator and is stripped.
 */
const ARABIC_DECIMAL_SEPARATOR = 0x066b;

/**
 * Reduce anything a user might type into a plain Latin numeric string:
 * Persian (۰-۹) and Arabic-Indic (٠-٩) digits become Latin and Latin digits
 * (0-9) pass through — a Latin keyboard, a mobile `inputMode` keypad and every
 * number arriving from the API are Latin, so they have to be read, not dropped;
 * group separators ("," "٬" "،" "_"), whitespace and stray characters are
 * dropped; a leading "-" and at most one decimal point survive — both "." and
 * the Arabic decimal separator "٫" (U+066B) count as that decimal point.
 * Returns "" when no digit remains, so callers never have to distinguish ""
 * from garbage.
 */
export function normalizeDigits(raw: string): string {
  let out = "";
  let digits = 0;
  let seenDot = false;

  for (const char of raw) {
    const code = char.codePointAt(0) ?? 0;

    if (code >= LATIN_ZERO && code <= LATIN_ZERO + 9) {
      out += String(code - LATIN_ZERO);
      digits += 1;
    } else if (code >= PERSIAN_ZERO && code <= PERSIAN_ZERO + 9) {
      out += String(code - PERSIAN_ZERO);
      digits += 1;
    } else if (code >= ARABIC_INDIC_ZERO && code <= ARABIC_INDIC_ZERO + 9) {
      out += String(code - ARABIC_INDIC_ZERO);
      digits += 1;
    } else if (
      char === DECIMAL_POINT ||
      code === ARABIC_DECIMAL_SEPARATOR
    ) {
      if (seenDot) continue;
      seenDot = true;
      out += DECIMAL_POINT;
    } else if (char === "-" && out === "") {
      // A sign only means something before the first digit.
      out = "-";
    }
    // Anything else — separators, whitespace, letters, "+" — is dropped.
  }

  return digits === 0 ? "" : out;
}

/**
 * Latin digits in place: Persian (۰-۹) and Arabic-Indic (٠-٩) become ASCII and
 * every other character — separators, "+", bidi marks — is kept. This is for a
 * live field such as the phone number, where `normalizeDigits` would drop the
 * "+" the user is still typing; parsing still goes through `normalizeDigits`.
 */
export function mapLatinDigits(raw: string): string {
  let out = "";
  for (const char of raw) {
    const code = char.codePointAt(0) ?? 0;
    if (code >= PERSIAN_ZERO && code <= PERSIAN_ZERO + 9) {
      out += String(code - PERSIAN_ZERO);
    } else if (code >= ARABIC_INDIC_ZERO && code <= ARABIC_INDIC_ZERO + 9) {
      out += String(code - ARABIC_INDIC_ZERO);
    } else {
      out += char;
    }
  }
  return out;
}

/**
 * What a numeric field hands react-hook-form: always a real `number`, never a
 * formatted string. It has to be a number because `price` travels as multipart
 * and the backend upload interceptor only coerces a string when
 * `!isNaN(Number(value))` — a grouped string such as "1,850,000" survives as a
 * string and `@IsNumber()` rejects the request with 400. Empty or unparseable
 * input is 0.
 */
export function parseNumericInput(raw: string): number {
  const normalized = normalizeDigits(raw);
  if (normalized === "") return 0;

  const value = Number(normalized);
  return Number.isFinite(value) ? value : 0;
}

/**
 * Regroup a Latin digit string for display while the user is typing:
 * "1850000" -> "1,850,000". Latin digits and a Latin comma only — see the
 * locale note at the top of this file. The fractional part is left alone:
 * "1850000.5" -> "1,850,000.5".
 */
export function formatGroupedInput(raw: string): string {
  const normalized = normalizeDigits(raw);
  if (normalized === "") return "";

  const negative = normalized.startsWith("-");
  const [whole, ...fraction] = (negative ? normalized.slice(1) : normalized).split(
    DECIMAL_POINT
  );
  const grouped = whole.replace(
    /\B(?=(\d{3})+(?!\d))/g,
    GROUP_SEPARATOR
  );
  const tail = fraction.length > 0 ? `${DECIMAL_POINT}${fraction.join("")}` : "";

  return `${negative ? "-" : ""}${grouped}${tail}`;
}

/** A value split into a number, an unparseable string, or nothing at all. */
type ResolvedNumber =
  | { kind: "number"; value: number }
  | { kind: "text"; value: string };

function resolve(value: number | string | null | undefined): ResolvedNumber | null {
  if (value === null || value === undefined) return null;

  if (typeof value === "number") {
    return Number.isFinite(value) ? { kind: "number", value } : null;
  }

  const numeric = Number(value);
  return Number.isFinite(numeric)
    ? { kind: "number", value: numeric }
    : { kind: "text", value };
}

/**
 * Options for the read-only formatters. Only what a real caller needs lives
 * here, so the default stays the value's own precision.
 */
export interface NumberFormatOptions {
  /**
   * Most fraction digits to print; `Intl` rounds the rest. Omitted keeps the
   * value's own precision, which is what prices and counts want. The upload
   * meter asks for one so a byte size stays on a single line.
   */
  maximumFractionDigits?: number;
}

/**
 * Shared body of `formatNumber` / `formatPrice`: Persian digits and "٬"
 * grouping, the original text when the value is not numeric, or null when there
 * is nothing to print.
 */
function formatLocalized(
  value: number | string | null | undefined,
  options?: NumberFormatOptions
): string | null {
  const resolved = resolve(value);
  if (resolved === null) return null;

  return resolved.kind === "number"
    ? resolved.value.toLocaleString(PRICE_LOCALE, options)
    : resolved.value;
}

/**
 * A number for a read-only surface, without a unit: Persian digits, "٬"
 * grouping. `null` / `undefined` / `NaN` / `Infinity` -> "—". A non-numeric
 * string is echoed verbatim — a value we failed to read is better shown raw
 * than hidden. Note `Number("")` is 0, so an empty string prints "۰"; pass
 * `null`/`undefined` for a cell that has no value at all.
 */
export function formatNumber(
  value: number | string | null | undefined,
  options?: NumberFormatOptions
): string {
  return formatLocalized(value, options) ?? MISSING_VALUE;
}

/** `formatNumber` plus the تومان suffix. Same fallbacks, same echo rule. */
export function formatPrice(value: number | string | null | undefined): string {
  const formatted = formatLocalized(value);
  return formatted === null ? MISSING_VALUE : `${formatted}${CURRENCY_SUFFIX}`;
}

/**
 * `formatLocalized` for a menu language instead of the Persian default. Same
 * three outcomes (localised number / echoed string / null) — only the locale
 * changes, so the `—` and echo rules behave identically.
 */
function formatLocalizedFor(
  lang: string | null | undefined,
  value: number | string | null | undefined
): string | null {
  const resolved = resolve(value);
  if (resolved === null) return null;

  return resolved.kind === "number"
    ? resolved.value.toLocaleString(publicPriceLocale(lang).locale)
    : resolved.value;
}

/** `formatNumber` in the menu's language — digits and separators follow `lang`. */
export function formatNumberFor(
  lang: string | null | undefined,
  value: number | string | null | undefined
): string {
  return formatLocalizedFor(lang, value) ?? MISSING_VALUE;
}

/** `formatPrice` in the menu's language, with that language's currency suffix. */
export function formatPriceFor(
  lang: string | null | undefined,
  value: number | string | null | undefined
): string {
  const formatted = formatLocalizedFor(lang, value);
  return formatted === null
    ? MISSING_VALUE
    : `${formatted}${publicPriceLocale(lang).currency}`;
}
