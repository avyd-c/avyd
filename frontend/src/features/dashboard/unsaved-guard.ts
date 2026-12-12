/**
 * Decisions of the unsaved-changes guard (issue #116).
 *
 * An editor with unsaved edits must warn before the work is lost, whichever
 * way the owner leaves: an internal link, the browser back button, a tab
 * close, or the page's own «لغو تغییرات». The browser wiring lives in
 * `use-unsaved-guard.ts`; everything that is a decision rather than an effect
 * lives here, so vitest can lock it without a DOM.
 */

/**
 * What leaving would do with the unsaved edits: go to `href`, or throw them
 * away in place (the «لغو تغییرات» path).
 */
export type LeaveIntent =
  | { kind: "navigate"; href: string }
  | { kind: "discard" };

/** The two answers the leave dialog offers. */
export type LeaveChoice = "stay" | "discard";

/** What a choice actually does once the intent is known. */
export type LeaveAction =
  | { kind: "stay" }
  | { kind: "navigate"; href: string }
  | { kind: "discard" };

/**
 * Is this `href` an in-app destination the guard should intercept?
 *
 * Only same-app paths are navigations the App Router owns: an absolute URL, a
 * protocol-relative `//host`, a `mailto:`/`#hash` link or the current page
 * itself are left to the browser. `pathname` is optional so the rule can be
 * locked in a spec without a router.
 */
export function isInternalHref(
  href: string | null | undefined,
  pathname?: string
): href is string {
  if (!href || !href.startsWith("/") || href.startsWith("//")) return false;
  return href !== pathname;
}

/**
 * What confirming the leave dialog means.
 *
 * `stay` never leaves, even with a pending intent. With no intent there is
 * nothing to leave for, so a stray confirm is a no-op rather than a blind
 * navigation to a target that was already cleared.
 */
export function resolveLeaveChoice(
  intent: LeaveIntent | null,
  choice: LeaveChoice
): LeaveAction {
  if (choice === "stay" || intent === null) return { kind: "stay" };
  if (intent.kind === "navigate") {
    return { kind: "navigate", href: intent.href };
  }
  return { kind: "discard" };
}

/** The leave dialog's Persian copy, which differs by what is being left. */
export interface LeaveDialogCopy {
  title: string;
  description: string;
  confirmText: string;
  cancelText: string;
}

export function leaveDialogCopy(intent: LeaveIntent | null): LeaveDialogCopy {
  const discarding = intent?.kind === "discard";
  return {
    title: "تغییرات ذخیره‌نشده",
    description: discarding
      ? "تغییرات ذخیره‌نشده از بین می‌روند. مطمئن هستید؟"
      : "اگر از این صفحه خارج شوید، تغییرات ذخیره‌نشده از بین می‌روند. می‌توانید اول ذخیره کنید.",
    confirmText: discarding ? "دور انداختن تغییرات" : "خروج بدون ذخیره",
    cancelText: "ماندن",
  };
}
