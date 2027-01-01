import { CURRENCY_SUFFIX, formatNumber } from "@/libs/price";
import type {
  AssistantReport,
  ReportMetric,
} from "./types";

/**
 * Pure view model for a report card (mobile redesign §3).
 *
 * The wire prints metric values as bare Latin numbers (`formatAmount` in the
 * backend has no unit and no Persian digits), so the card — not the model
 * text — owns turning them into what the owner reads: Persian digits, the
 * product currency (تومان, the unit the backend contract prints amounts in)
 * on money metrics only, a Jalali period, and three different states for
 * zero / no-data / truncated. No DOM, unit-tested in `report-view.spec.ts`.
 */


/** Fold Persian/Arabic digits to Latin so a printed value can be parsed. */
function toLatinDigits(value: string): string {
  return value
    .replace(/[۰-۹]/g, (char) => String(char.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (char) => String(char.charCodeAt(0) - 0x0660));
}

/**
 * The leading number of a printed value plus whatever unit text follows it:
 * `"48,200,000"` → `{ value: 48200000, rest: "" }`, `"۹۸ سفارش"` →
 * `{ value: 98, rest: "سفارش" }`. `undefined` when the value does not start
 * with a number, so prose like «بدون تغییر» is never mangled.
 */
export function parseLeadingNumber(
  value: string
): { value: number; rest: string } | undefined {
  const latin = toLatinDigits(value.trim()).replace(/[٬]/g, ",");
  const match = /^([+-]?\d[\d,]*(?:\.\d+)?)\s*(.*)$/.exec(latin);
  if (!match) return undefined;
  const parsed = Number(match[1].replace(/,/g, ""));
  if (!Number.isFinite(parsed)) return undefined;
  return { value: parsed, rest: match[2].trim() };
}

/** True when a printed metric value is exactly zero (`۰`, `0 تومان`, `۰٪`). */
export function isZeroReportValue(value: string): boolean {
  const parsed = parseLeadingNumber(value);
  return parsed !== undefined && parsed.value === 0;
}

/**
 * Labels whose bare number is money. The backend labels are the known set
 * (فروش کل، میانگین هر سفارش، ارزش موجودی…); a count label never gains a
 * currency suffix, and a value that already prints its unit never gains a
 * second one. Anything outside the set stays unit-less rather than guessed.
 */
const MONEY_LABEL_HINTS = [
  "فروش کل",
  "فروش خالص",
  "میانگین هر سفارش",
  "میانگین فروش هر مشتری",
  "میانگین سبد",
  "ارزش موجودی",
  "هزینه تمام‌شده",
  "هزینه",
  "قیمت هر واحد",
  "بهای هر واحد",
  "بدهی",
  "مانده",
  "مبلغ",
  "درآمد",
  "حاشیه سود",
] as const;

export function isMoneyMetricLabel(label: string): boolean {
  if (label.includes("تعداد")) return false;
  return MONEY_LABEL_HINTS.some((hint) => label.includes(hint));
}

/**
 * A metric/row value as the owner reads it: Persian digits and grouping,
 * its own printed unit kept, and the product currency appended only when
 * the caller says the (unit-less) value is money.
 */
export function displayReportValue(
  value: string,
  options?: { money?: boolean }
): string {
  const parsed = parseLeadingNumber(value);
  if (!parsed) return value;
  const formatted = formatNumber(parsed.value);
  if (parsed.rest) {
    const joined =
      parsed.rest.startsWith("٪") || parsed.rest.startsWith("%")
        ? `${formatted}${parsed.rest}`
        : `${formatted} ${parsed.rest}`;
    return joined;
  }
  return options?.money ? `${formatted}${CURRENCY_SUFFIX}` : formatted;
}

/** A metric's value with its currency decided from its label. */
export function displayMetricValue(metric: ReportMetric): string {
  return displayReportValue(metric.value, {
    money: isMoneyMetricLabel(metric.label),
  });
}

// ---------------------------------------------------------------- dates

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_FORMAT = new Intl.DateTimeFormat("fa-IR", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "Asia/Tehran",
});

/** One ISO day (`2026-12-01`) in Jalali, or the raw text when it is not a day. */
export function formatIsoDay(value: string): string {
  const trimmed = value.trim();
  if (!ISO_DAY.test(trimmed)) return value;
  const timestamp = Date.parse(`${trimmed}T00:00:00Z`);
  if (!Number.isFinite(timestamp)) return value;
  return DAY_FORMAT.format(new Date(timestamp));
}

/**
 * The report period in one format: an ISO range the backend stamps
 * (`2026-11-25 تا 2026-12-01`) becomes a Jalali range; a label the backend
 * or the demo already wrote in Persian is echoed unchanged.
 */
export function formatPeriodLabel(period: string | undefined): string {
  if (!period) return "";
  const parts = period.split(" تا ");
  if (parts.length === 2 && ISO_DAY.test(parts[0].trim()) && ISO_DAY.test(parts[1].trim())) {
    return `${formatIsoDay(parts[0])} تا ${formatIsoDay(parts[1])}`;
  }
  return formatIsoDay(period);
}

/** `generatedAt` in Persian, or `undefined` when it cannot be parsed. */
export function formatReportDateTime(
  value: string | undefined
): string | undefined {
  if (!value) return undefined;
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return undefined;
  return new Intl.DateTimeFormat("fa-IR", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Tehran",
  }).format(new Date(timestamp));
}

// ------------------------------------------------------------ data states

export type ReportDataState = "empty" | "zero" | "ready";

/**
 * Zero, no-data and ready are three different answers (§3.3): a report with
 * no metrics and no rows found nothing, a report whose metrics are all
 * zero measured a real zero, and anything else is shown as-is.
 */
export function reportDataState(report: AssistantReport): ReportDataState {
  const hasRows = (report.rows?.length ?? 0) > 0;
  if (report.metrics.length === 0 && !hasRows) return "empty";
  if (
    !hasRows &&
    report.metrics.length > 0 &&
    report.metrics.every((metric) => isZeroReportValue(metric.value))
  ) {
    return "zero";
  }
  return "ready";
}

/**
 * The truncation line with counts when the wire carries them: how many
 * rows are on the card out of how many the tool saw (`totalRows`).
 */
export function truncationSummary(
  report: AssistantReport
): string | undefined {
  if (report.truncated !== true) return undefined;
  const shown = report.rows?.length ?? report.metrics.length;
  const total = report.totalRows;
  if (
    typeof total === "number" &&
    Number.isFinite(total) &&
    total > shown
  ) {
    return `فقط ${formatNumber(shown)} ردیف از ${formatNumber(total)} ردیف نمایش داده شده است؛ بقیهٔ داده‌ها در این کارت نیست.`;
  }
  return "نمایش این گزارش ناقص است و ممکن است همهٔ داده‌ها نشان داده نشده باشند.";
}

/**
 * The low-stock caveat: «هیچ قلمی رو به اتمام نیست» is a threshold reading,
 * never a weekend-sufficiency or purchase-quantity answer. Present only
 * when the card's running-out metric is a measured zero.
 */
export const STOCK_THRESHOLD_LIMITATION =
  "هیچ قلمی به آستانهٔ کمبود نرسیده است. اما این گزارش به‌تنهایی نمی‌گوید برای آخر هفته چه مقدار لازم دارید؛ مقدار خرید به مصرف موردنیاز بستگی دارد. می‌خواهید موجودی یک مادهٔ مشخص را بررسی کنیم؟";

export function stockThresholdLimitation(
  report: AssistantReport
): string | undefined {
  const runningOut = report.metrics.find((metric) =>
    metric.label.includes("رو به اتمام")
  );
  if (!runningOut || !isZeroReportValue(runningOut.value)) return undefined;
  return STOCK_THRESHOLD_LIMITATION;
}
