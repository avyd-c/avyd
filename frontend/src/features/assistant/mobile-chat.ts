import { isGuideMessage } from "./grounding";
import { stockThresholdLimitation } from "./report-view";
import type { AssistantMessage } from "./types";

/**
 * Pure decisions for the focused mobile chat (§2): when to follow the tail
 * of the transcript, what Back closes first, how a starter prompt meets an
 * existing draft, which follow-ups belong under an answer, and when the
 * software keyboard has shrunk the visual viewport. The page owns the DOM;
 * this file owns the rules, so each one is unit-tested without a browser.
 */

// --------------------------------------------------------------------- scroll

/** Distance from the bottom that still counts as "reading the tail". */
export const NEAR_BOTTOM_THRESHOLD_PX = 96;

export interface ScrollMetrics {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
}

/**
 * Near the end of the list, so a new turn may follow it. Content shorter
 * than the viewport is always near the bottom (there is nowhere else to be).
 */
export function isNearBottom(
  metrics: ScrollMetrics,
  threshold: number = NEAR_BOTTOM_THRESHOLD_PX
): boolean {
  const distance =
    metrics.scrollHeight - metrics.clientHeight - metrics.scrollTop;
  return distance <= Math.max(threshold, 0);
}

// ---------------------------------------------------------------------- back

export type BackAction = "close-sheet" | "close-menu" | "leave";

/**
 * Back closes the open layer first: the conversation sheet (a modal over
 * the chat) before the header options menu under it, and only then leaves
 * the page. Messages and the draft are never touched by any branch.
 */
export function resolveBackAction(state: {
  sheetOpen: boolean;
  menuOpen: boolean;
}): BackAction {
  if (state.sheetOpen) return "close-sheet";
  if (state.menuOpen) return "close-menu";
  return "leave";
}

/**
 * Leaving the chat returns to the previous in-app page when there is one,
 * else to «بیشتر» — never to an guessed destination.
 */
export function exitDestination(canGoBack: boolean): "back" | "/dashboard/more" {
  return canGoBack ? "back" : "/dashboard/more";
}

// --------------------------------------------------------------------- draft

/**
 * A starter prompt fills the composer for review — it never silently
 * replaces what the owner is already typing. An empty composer takes the
 * prompt as-is; a non-empty one gains the prompt on a new line, where the
 * owner can keep, edit or delete either part before sending.
 */
export function mergeDraftForPrompt(current: string, prompt: string): string {
  const next = prompt.trim();
  if (!next) return current;
  if (!current.trim()) return next;
  if (current.trim() === next) return current;
  return `${current.trimEnd()}\n${next}`;
}

// ---------------------------------------------------------------- follow-ups

/**
 * Suggestions under an answer come from that answer, not from a fixed row:
 * a sales report offers its deeper cuts, a stock report that found nothing
 * at the threshold offers the one-item check the limitation asks about,
 * a pending proposed action offers nothing — the decision is the card —
 * and guide/unknown reports offer nothing at all.
 */
export function followUpPrompts(message: AssistantMessage): string[] {
  if (message.role !== "assistant") return [];
  if (message.action?.status === "pending" || message.action?.status === "failed") {
    return [];
  }
  if ((message.clarification?.options.length ?? 0) > 0) return [];

  const report = message.report;
  if (!report) return [];

  // Follow-ups deepen a business answer; a guide card measured nothing, so
  // there is nothing under it to follow up. Unknown reports get none either
  // — never a generic detail prompt.
  if (isGuideMessage(message)) return [];

  if (stockThresholdLimitation(report)) {
    return [
      "موجودی یک ماده مشخص را بررسی کن",
      "اقلام رو به اتمام را نشان بده",
    ];
  }
  if (report.title.includes("فروش")) {
    return [
      "جزئیات فروش این بازه را بیشتر توضیح بده",
      "همین گزارش فروش را برای ۳۰ روز گذشته بده",
    ];
  }
  if (report.title.includes("موجودی") || report.title.includes("انبار")) {
    return [
      "اقلام رو به اتمام را نشان بده",
      "موجودی یک ماده مشخص را بررسی کن",
    ];
  }
  return [];
}

// ----------------------------------------------------------------- keyboard

/** Shrinkage below this is URL-bar traffic, not the software keyboard. */
export const KEYBOARD_INSET_THRESHOLD_PX = 80;

/**
 * The visual-viewport height to pin the chat to while the keyboard is up,
 * or `null` to keep the layout height (`h-full`/`dvh`). Only a keyboard-
 * sized shrink counts; the caller removes its listener on unmount.
 */
export function keyboardViewportHeight(
  layoutHeight: number,
  visualHeight: number | null | undefined
): number | null {
  if (
    typeof visualHeight !== "number" ||
    !Number.isFinite(visualHeight) ||
    visualHeight <= 0 ||
    !Number.isFinite(layoutHeight) ||
    layoutHeight <= 0
  ) {
    return null;
  }
  if (layoutHeight - visualHeight < KEYBOARD_INSET_THRESHOLD_PX) return null;
  return Math.round(visualHeight);
}
