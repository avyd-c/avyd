import { formatNumber } from "@/libs/price";
import type {
  AssistantClarification,
  AssistantEvidence,
} from "./types";

/**
 * Pure view models for the additive parts of an assistant answer (#267):
 * clarification options, grounded evidence and truncation.
 *
 * No DOM and no React, so every decision here is unit-tested in
 * `grounding.spec.ts`: which option text is sent back, how a resolved argument
 * is rendered, and when the truncation notice is shown.
 */

// ---------------------------------------------------------------- clarification

/** One choice chip as the bubble renders it. */
export interface ClarificationChip {
  id: string;
  label: string;
  hint?: string;
  /** The next message text: the label, never the option id (reply-only backend). */
  message: string;
  /** The sentence a screen reader announces, hint included. */
  ariaLabel: string;
}

/**
 * The options of a clarification, in the server's order.
 *
 * A chip sends text back, not an id: the request DTO has no option-id field
 * yet. The hint is appended when present because two options may share a
 * label («پیتزا مخصوص» in two menus) and the bare label would re-ask the same
 * question. A blank label is dropped rather than rendered as an empty button.
 */
export function clarificationChips(
  clarification: AssistantClarification | undefined
): ClarificationChip[] {
  if (!clarification || !Array.isArray(clarification.options)) return [];

  const chips: ClarificationChip[] = [];
  for (const option of clarification.options) {
    const label =
      typeof option.label === "string" ? option.label.trim() : "";
    if (!label) continue;

    const hint =
      typeof option.hint === "string" && option.hint.trim()
        ? option.hint.trim()
        : undefined;

    chips.push({
      id: option.id,
      label,
      ...(hint ? { hint } : {}),
      // The hint disambiguates a shared label until the id round-trip exists.
      message: hint ? `${label} (${hint})` : label,
      ariaLabel: hint ? `${label} — ${hint}` : label,
    });
  }
  return chips;
}

// --------------------------------------------------------------------- evidence

/** One `key: value` pair of a resolved tool argument. */
export interface EvidenceArg {
  key: string;
  value: string;
}

/** One evidence entry as a collapsed expander renders it. */
export interface EvidenceSummary {
  id: string;
  /** Persian heading, e.g. «شاهد ۱: sales_report». */
  title: string;
  /** Resolved arguments in the order the server sent them. */
  args: EvidenceArg[];
  rowCount?: number;
  window?: { from: string; to: string };
  /** Ids the tool output contained, deduplicated and non-empty. */
  sourceIds: string[];
}

/**
 * One argument value as text.
 *
 * Numbers go through `formatNumber` like every other read-only number in the
 * dashboard; an array is joined with the Persian comma and an object is kept
 * as JSON rather than `[object Object]`. A value that cannot be read
 * (`null` / `undefined` / a non-finite number) or stringified degrades to «—»
 * instead of printing `NaN` or throwing inside a render.
 */
function formatArgValue(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "string") return value;
  if (typeof value === "number") {
    return Number.isFinite(value) ? formatNumber(value) : "—";
  }
  if (typeof value === "boolean") return value ? "بله" : "خیر";
  if (Array.isArray(value)) {
    return value
      .map(formatArgValue)
      .filter((part) => part.length > 0)
      .join("، ");
  }
  if (typeof value === "object") {
    try {
      return JSON.stringify(value);
    } catch {
      return "—";
    }
  }
  return String(value);
}

/** The resolved arguments of one tool run, one pair per non-undefined value. */
export function evidenceArgs(
  args: Record<string, unknown> | undefined
): EvidenceArg[] {
  if (!args) return [];
  return Object.entries(args)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => ({ key, value: formatArgValue(value) }));
}

/**
 * Evidence entries as summary rows.
 *
 * The ordinal is the entry's position, so it matches the `e1`, `e2` ids the
 * server assigned. Source ids are filtered to non-empty strings and
 * deduplicated; a malformed entry still renders a heading rather than
 * disappearing silently.
 */
export function evidenceSummaries(
  evidence: AssistantEvidence[] | undefined
): EvidenceSummary[] {
  if (!Array.isArray(evidence)) return [];

  return evidence.map((entry, index) => {
    const tool =
      typeof entry.tool === "string" && entry.tool.trim()
        ? entry.tool.trim()
        : undefined;
    const ordinal = formatNumber(index + 1);

    const sourceIds: string[] = [];
    const seen = new Set<string>();
    const rawIds = Array.isArray(entry.sourceIds) ? entry.sourceIds : [];
    for (const raw of rawIds) {
      if (typeof raw !== "string") continue;
      const id = raw.trim();
      if (!id || seen.has(id)) continue;
      seen.add(id);
      sourceIds.push(id);
    }

    const from = entry.window?.from;
    const to = entry.window?.to;

    return {
      id:
        typeof entry.id === "string" && entry.id ? entry.id : `e${index + 1}`,
      title: tool ? `شاهد ${ordinal}: ${tool}` : `شاهد ${ordinal}`,
      args: evidenceArgs(entry.args),
      ...(typeof entry.rowCount === "number" &&
      Number.isFinite(entry.rowCount)
        ? { rowCount: entry.rowCount }
        : {}),
      ...(from && to ? { window: { from, to } } : {}),
      sourceIds,
    };
  });
}

// ------------------------------------------------------------------- truncation

export type TruncationKind = "none" | "capped";

/**
 * Only an explicit `true` is truncated.
 *
 * This is the answer-level flag (the step cap or a cut tool result); a
 * truncated report already says so in its own footer, so it is not folded in
 * here and the notice is never shown twice.
 */
export function classifyTruncation(
  truncated: boolean | undefined
): TruncationKind {
  return truncated === true ? "capped" : "none";
}

/** Non-alarming Persian copy: the answer is shortened, not failed. */
export const ASSISTANT_TRUNCATION_NOTICE =
  "بخشی از پاسخ کوتاه شده است؛ ممکن است همه داده‌ها نمایش داده نشده باشد.";

/**
 * The notice to render, or `undefined` when there is nothing to add.
 *
 * A truncated report already says so in its own footer, so the answer-level
 * notice is suppressed for it (`reportTruncated`) rather than repeating the
 * same warning twice.
 */
export function truncationNotice(
  truncated: boolean | undefined,
  reportTruncated?: boolean
): string | undefined {
  if (reportTruncated === true) return undefined;
  return classifyTruncation(truncated) === "capped"
    ? ASSISTANT_TRUNCATION_NOTICE
    : undefined;
}
