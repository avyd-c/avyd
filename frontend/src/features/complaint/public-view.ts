import { publicStrings } from "@/features/i18n/public-strings";
import { isBareEnvelope } from "@/libs/api-errors";
import type { PublicComplaint } from "./schemas";

/**
 * Pure view logic for the public complaint lookup page (#296).
 *
 * PUBLIC-ONLY MODULE: it reads the customer dictionary, so the dashboard
 * complaints page must never import it (`frontend/AGENTS.md` §8.15). The
 * dashboard imports its wire types from `schemas.ts`, which stays free of
 * `features/i18n/`.
 */

/** Why the lookup failed: a wrong link is final, everything else retries. */
export type LookupFailure = "not-found" | "error";

/**
 * The token out of `useParams()`: a `[token]` segment can arrive as an array
 * (catch-all shape) and may carry stray whitespace, and both would break the
 * request path.
 */
export function lookupTokenFromParam(
  raw: string | string[] | undefined,
): string {
  const token = Array.isArray(raw) ? raw[0] : raw;
  return (token ?? "").trim();
}

/**
 * The four complaint statuses in the menu's language.
 *
 * An unknown status falls through to the raw code rather than blank text, so a
 * status the frontend has never heard of stays visible. The owner's Persian
 * `complaintStatusLabel` in `schemas.ts` is a separate map on purpose: the
 * dashboard is Persian by design and must not pull the customer dictionary.
 */
export function publicComplaintStatusLabel(
  lang: string | null | undefined,
  status: string,
): string {
  const s = publicStrings(lang);
  const labels: Record<string, string> = {
    new: s.complaint_status_new,
    in_review: s.complaint_status_in_review,
    resolved: s.complaint_status_resolved,
    rejected: s.complaint_status_rejected,
  };
  return labels[status] ?? status;
}

/** Whether a reply exists at all. `reply` is `''` (never null) when none. */
export function hasComplaintReply(
  reply: string | null | undefined,
): boolean {
  return (reply ?? "").trim() !== "";
}

/** Everything the lookup card renders, decided once and testable purely. */
export interface PublicComplaintView {
  statusLabel: string;
  hasReply: boolean;
  /** Trimmed reply text; `''` when there is none. */
  replyText: string;
  /** Only a real reply can have a date; `null` otherwise. */
  repliedAt: string | null;
  createdAt: string;
}

/**
 * The raw `{ status, reply, repliedAt, createdAt }` payload as the card shows
 * it. Two rules live here rather than in JSX: a blank reply is "no reply" even
 * if the server echoed whitespace, and a date is never shown for a reply that
 * does not exist (a legacy row may carry a stray `repliedAt`).
 */
export function publicComplaintView(
  lang: string | null | undefined,
  complaint: PublicComplaint,
): PublicComplaintView {
  const hasReply = hasComplaintReply(complaint.reply);
  return {
    statusLabel: publicComplaintStatusLabel(lang, complaint.status),
    hasReply,
    replyText: hasReply ? complaint.reply.trim() : "",
    repliedAt: hasReply ? (complaint.repliedAt ?? null) : null,
    createdAt: complaint.createdAt,
  };
}

/**
 * Classify a failed lookup. The thunk rejects with the whole envelope, so a
 * 404 (`complaint.complaint_not_found`) is readable without the axios wrapper;
 * anything else is retryable.
 */
export function lookupFailureState(err: unknown): LookupFailure {
  if (isBareEnvelope(err) && err.statusCode === 404) return "not-found";
  return "error";
}
