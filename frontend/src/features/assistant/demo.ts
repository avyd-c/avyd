import type { AssistantMessage } from "./types";

/**
 * W0-08 — the offline demo is a build-time option, never a runtime fallback.
 *
 * `NEXT_PUBLIC_ASSISTANT_DEMO` is inlined into the bundle by Next at build, so
 * a default build can never turn the fabricated figures on from the browser.
 * These helpers are pure (no DOM, no `process.env` reads of their own) so the
 * decision and the greeting are unit-testable; `store/assistant/action.ts` and
 * the slice are the only callers that read the env var.
 */

export const ASSISTANT_DEMO_ENV = "NEXT_PUBLIC_ASSISTANT_DEMO";

/** Off unless the baked value is literally `true` (case/space insensitive). */
export function isAssistantDemoEnabled(flag: string | undefined): boolean {
  return typeof flag === "string" && flag.trim().toLowerCase() === "true";
}

/**
 * The greeting is prose only: the old build injected a canned SALES_REPORT and
 * a «نسخه نمایشی» badge on first paint, which was a fabricated number shown as
 * if it were the owner's data. Keeping the text here means the slice never
 * imports `engine.ts`, so the engine is not in the default bundle at all.
 */
const ZWNJ = "\u200c";
export const ASSISTANT_GREETING_TEXT =
  `سلام! من دستیار هوشمند آوید هستم. کسب${ZWNJ}وکارت را می${ZWNJ}شناسم؛ بگو چه گزارشی می${ZWNJ}خواهی یا چه چیزی را باید تغییر بدهم.`;

export function initialAssistantMessages(): AssistantMessage[] {
  return [{ id: "greeting", role: "assistant", text: ASSISTANT_GREETING_TEXT }];
}

/**
 * Only a gateway/upstream outage (or a network error with no HTTP status) may
 * be answered by the demo engine — and only when the flag is on. A missing
 * route (404) and a disabled assistant (503) are real answers, never a pretext
 * to show fabricated data.
 */
export const FALLBACK_STATUSES = [502, 504] as const;

/** The copy for 503: the server is up, the assistant is not configured. */
export const ASSISTANT_NOT_ACTIVE_MESSAGE =
  "دستیار روی این سرور فعال نیست.";

/** An anomalous 200 with no `data` is still a failed turn, not a demo reply. */
export const ASSISTANT_NO_REPLY_MESSAGE =
  "دستیار پاسخی نداد. دوباره تلاش کن.";

export type AssistantFailureKind =
  /** Answer with the offline engine — only when the demo flag is on. */
  | "demo"
  /** A 503: reject with a clear message and keep the retry affordance. */
  | "not-active"
  /** Every other failure: the normal `handleError` path, retryable in the UI. */
  | "retry";

/**
 * One place for the failure decision, so the two answers "demo off" and
 * "404/503" cannot drift apart in the thunk.
 */
export function classifyAssistantFailure(
  status: number | undefined,
  demoEnabled: boolean
): AssistantFailureKind {
  if (status === 503) return "not-active";
  if (
    demoEnabled &&
    (status === undefined ||
      (FALLBACK_STATUSES as readonly number[]).includes(status))
  ) {
    return "demo";
  }
  return "retry";
}
