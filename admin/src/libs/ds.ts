/** DS v4 status tones — single source for `Badge` tones. */
export type DsTone = "neutral" | "success" | "warning" | "danger" | "info";

export const badgeToneClasses: Record<DsTone, string> = {
  neutral: "bg-stone-100 text-stone-700 dark:bg-white/10 dark:text-stone-200",
  success:
    "bg-green-100 text-green-800 dark:bg-green-500/15 dark:text-green-300",
  warning:
    "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
  danger: "bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300",
  info: "bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300",
};

const SUCCESS_STATUS = new Set([
  "success",
  "paid",
  "delivered",
  "تأیید",
  "تایید",
  "پرداخت",
]);

const NEUTRAL_STATUS = new Set(["pending", "preparing", "در انتظار"]);

const WARNING_STATUS = new Set(["warning", "low"]);

const DANGER_STATUS = new Set(["failed", "cancelled", "canceled", "لغو"]);

/**
 * Map a Persian/English status word to a Badge tone.
 * Unknown (or empty) input falls back to `info`.
 * Arabic ي/ك keystrokes normalize to Persian ی/ک so both layouts hit.
 */
export function dsToneFromStatus(status: string): DsTone {
  const key = status
    .trim()
    .toLowerCase()
    .replace(/ي/g, "ی")
    .replace(/ك/g, "ک");
  if (SUCCESS_STATUS.has(key)) return "success";
  if (NEUTRAL_STATUS.has(key)) return "neutral";
  if (WARNING_STATUS.has(key)) return "warning";
  if (DANGER_STATUS.has(key)) return "danger";
  return "info";
}
