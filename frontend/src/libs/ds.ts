/**
 * DS v4 pure helpers (legacy Ember/Ink token names over the espresso/cream/
 * caramel cafe palette). Status-tone utilities shared by `Badge` and status
 * displays. No JSX, no I/O — safe for vitest.
 */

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

const SUCCESS_WORDS = new Set(["success", "paid", "delivered", "تأیید", "تایید", "پرداخت"]);
const NEUTRAL_WORDS = new Set(["pending", "preparing", "در انتظار"]);
const WARNING_WORDS = new Set(["warning", "low"]);
const DANGER_WORDS = new Set(["failed", "cancelled", "canceled", "لغو"]);

/**
 * Maps a Persian/English status word to a `DsTone`.
 * Exact match after trim + lowercase; Arabic yeh/kaf keystrokes are
 * normalized to their Persian forms so both layouts hit the same word.
 * Anything unlisted falls back to `"info"`.
 */
export function dsToneFromStatus(status: string): DsTone {
  const normalized = status
    .trim()
    .toLowerCase()
    .replace(/ي/g, "ی")
    .replace(/ك/g, "ک");
  if (SUCCESS_WORDS.has(normalized)) return "success";
  if (NEUTRAL_WORDS.has(normalized)) return "neutral";
  if (WARNING_WORDS.has(normalized)) return "warning";
  if (DANGER_WORDS.has(normalized)) return "danger";
  return "info";
}
