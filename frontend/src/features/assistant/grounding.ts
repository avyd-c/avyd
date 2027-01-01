import { formatNumber } from "@/libs/price";
import type {
  AssistantClarification,
  AssistantEvidence,
  AssistantGrounding,
  AssistantMessage,
  AssistantReport,
  ProposedAction,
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
  /** `tool` | `document` | `computed` as the server reported it. */
  kind?: string;
  /** Citation source path for a document chunk (سند §۲). */
  sourcePath?: string;
  /** The dashboard page that shows the same numbers, when the tool has one. */
  dashboardPath?: string;
}

/**
 * Where each read tool's numbers live in the panel (سند §۴: مسیر همان صفحه).
 * A tool absent here has no single page; the expander then shows no link
 * instead of inventing a route.
 */
export const TOOL_DASHBOARD_PATHS: Record<string, string> = {
  sales_report: "/dashboard/reports",
  reports_overview: "/dashboard/reports",
  customer_insight: "/dashboard/analytics",
  menu_engineering: "/dashboard/analytics",
  ratings_insight: "/dashboard/ratings",
  complaint_insight: "/dashboard/complaints",
  debt_report: "/dashboard/debts",
  expense_report: "/dashboard/expenses",
  shift_report: "/dashboard/shifts",
  cash_register_report: "/dashboard/cash-registers",
  orders_overview: "/dashboard/orders",
  order_lookup: "/dashboard/orders",
  tables_overview: "/dashboard/tables",
  reservations_overview: "/dashboard/reservations",
  purchase_overview: "/dashboard/purchases",
  stock_proposal_list: "/dashboard/stock-proposals",
  stock_proposal_suggest: "/dashboard/stock-proposals",
  inventory_search: "/dashboard/inventory",
  stock_audit: "/dashboard/inventory",
  list_menus: "/dashboard/menus",
  find_menu_items: "/dashboard/menus",
  recipe_lookup: "/dashboard/recipes",
  employee_list: "/dashboard/employees",
  subscription_status: "/dashboard/settings/billing",
  daily_briefing: "/dashboard",
};

/**
 * The read tools that answer from help/capability docs, never from the
 * owner's business data. Their ids are internal: they never count as
 * business evidence and never appear in a normal-view evidence title.
 */
export const HELP_TOOL_IDS: ReadonlySet<string> = new Set([
  "app_help",
  "capability_lookup",
]);

/**
 * At least one entry is the owner's real data: a `tool`/`computed` run whose
 * tool is not a help tool. Document chunks and help runs are not business
 * evidence, however well grounded the prose around them is.
 */
export function hasBusinessEvidence(
  evidence: AssistantEvidence[] | undefined
): boolean {
  if (!Array.isArray(evidence)) return false;
  return evidence.some(
    (entry) =>
      (entry.kind === "tool" || entry.kind === "computed") &&
      !(entry.tool !== undefined && HELP_TOOL_IDS.has(entry.tool))
  );
}

/** A report card that describes the product, not a measured business window. */
export function isGuideReport(
  report: AssistantReport | undefined
): boolean {
  if (!report) return false;
  const title = report.title.trim();
  return title.startsWith("راهنمای آوید") || title.startsWith("قابلیت آوید");
}

/**
 * A guide answer: no business evidence at all — only help/document sources —
 * or a guide-titled report. The title arm also catches stored turns from
 * before the backend stopped stamping a period on guide reports, whose
 * evidence is a lone `capability_lookup` run.
 */
export function isGuideMessage(
  message: Pick<AssistantMessage, "report" | "evidence" | "action">
): boolean {
  if (isGuideReport(message.report)) return true;
  const evidence = message.evidence;
  if (!Array.isArray(evidence) || evidence.length === 0) return false;
  if (hasBusinessEvidence(evidence)) return false;
  return evidence.every(
    (entry) =>
      entry.kind === "document" ||
      (entry.tool !== undefined && HELP_TOOL_IDS.has(entry.tool))
  );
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

    const dashboardPath = tool ? TOOL_DASHBOARD_PATHS[tool] : undefined;
    // Internal help ids never appear in a normal-view title: a guide source
    // reads as «راهنمای آوید» and any other document chunk as «منبع راهنما»
    // (its `sourcePath` row still shows the path). Business tools keep the
    // «شاهد N: tool» format.
    let title = `شاهد ${ordinal}`;
    if (tool !== undefined && HELP_TOOL_IDS.has(tool)) {
      title = "راهنمای آوید";
    } else if (entry.kind === "document") {
      title = "منبع راهنما";
    } else if (tool) {
      title = `شاهد ${ordinal}: ${tool}`;
    }
    return {
      id:
        typeof entry.id === "string" && entry.id ? entry.id : `e${index + 1}`,
      title,
      args: evidenceArgs(entry.args),
      ...(typeof entry.rowCount === "number" &&
      Number.isFinite(entry.rowCount)
        ? { rowCount: entry.rowCount }
        : {}),
      ...(from && to ? { window: { from, to } } : {}),
      sourceIds,
      ...(typeof entry.kind === "string" && entry.kind
        ? { kind: entry.kind }
        : {}),
      ...(typeof entry.sourcePath === "string" && entry.sourcePath
        ? { sourcePath: entry.sourcePath }
        : {}),
      ...(dashboardPath ? { dashboardPath } : {}),
    };
  });
}

// ------------------------------------------------------------------- grounding

/** The badge under an answer: verified data, or a partial-check warning. */
export interface GroundingBadge {
  label: string;
  tone: "success" | "warning";
}

/** What the badge decision needs from the turn besides the verdict itself. */
export interface GroundingBadgeContext {
  evidence?: AssistantEvidence[];
  report?: AssistantReport;
  action?: ProposedAction;
}

/**
 * The grounding verdict as a badge, or `undefined` for a prose-only answer.
 *
 * The success badge («مستند به دادهٔ واقعی») is defence-in-depth: it shows
 * only for a verified answer (`numericCheck` not failed) backed by at least
 * one business-evidence entry and a business report/action. A help/document
 * answer is well grounded as *prose*, but it measured nothing — no success
 * badge, and no warning either. The partial/failed warning likewise shows
 * only for business-bearing answers (at least one business-evidence entry);
 * an unverified warning additionally needs the business structured card.
 * The partial/failed warning intentionally requires only business evidence
 * (not a structured card) because it flags a printed-number failure in
 * prose that can exist even when a stored card was dropped on reload; it
 * is a warning, never the verified success badge.
 *
 * `partial` means the model printed a number no tool reported — the answer
 * was already replaced with card fields server-side, but the owner still
 * sees that a check did not fully pass (§۷: failure is never success).
 */
export function groundingBadge(
  grounding: AssistantGrounding | undefined,
  context?: GroundingBadgeContext
): GroundingBadge | undefined {
  if (!grounding) return undefined;
  if (!hasBusinessEvidence(context?.evidence)) return undefined;

  const report = context?.report;
  const hasBusinessStructured =
    (report !== undefined && !isGuideReport(report)) ||
    context?.action !== undefined;

  if (grounding.status === "partial" || grounding.numericCheck === "failed") {
    return { label: "بخشی از پاسخ نیازمند بررسی است", tone: "warning" };
  }
  if (grounding.status === "verified") {
    // `numericCheck === "failed"` already returned the warning above.
    return hasBusinessStructured
      ? { label: "مستند به دادهٔ واقعی", tone: "success" }
      : undefined;
  }
  // An unverified answer that still carries a business report/action must
  // not read as a settled result (§3.3); a prose-only chat answer (or a
  // guide card) stays unbadged.
  if (grounding.status === "unverified" && hasBusinessStructured) {
    return { label: "این پاسخ از دادهٔ واقعی تأیید نشده است", tone: "warning" };
  }
  return undefined;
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
