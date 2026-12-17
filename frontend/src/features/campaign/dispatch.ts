import type { PaginationMeta } from "@/types/api";
import {
  CAMPAIGN_CHANNELS,
  CAMPAIGN_DISPATCH_STATUSES,
  type CampaignDispatchCounts,
  type CampaignDispatchType,
} from "./types";

/**
 * The delivery log of one campaign (`GET /campaign/:id/dispatches`, #209).
 *
 * A dispatch row is one claimed recipient: the unique `[campaignId, recipient]`
 * index is what makes a retry idempotent, and `attempts` is how many provider
 * tries that row has taken (capped by the backend). The endpoint is paginated
 * like every list.
 */
export const CAMPAIGN_DISPATCH_PAGE_SIZE = 10;

const positiveInt = (value: unknown, fallback: number) =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.max(1, Math.trunc(value))
    : fallback;

const oneOf = <T extends string>(
  allowed: readonly T[],
  value: unknown,
  fallback: T,
): T =>
  typeof value === "string" && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;

const optionalString = (value: unknown): string | null =>
  typeof value === "string" && value ? value : null;

/** One wire dispatch row; rows without an id are dropped by the reader. */
export function normalizeDispatch(raw: unknown): CampaignDispatchType | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Partial<CampaignDispatchType>;
  const id =
    typeof row._id === "string" && row._id
      ? row._id
      : typeof row.id === "string"
        ? row.id
        : "";
  if (!id) return null;
  return {
    _id: id,
    id: typeof row.id === "string" && row.id ? row.id : id,
    customerId: typeof row.customerId === "string" ? row.customerId : null,
    recipient: typeof row.recipient === "string" ? row.recipient : "",
    channel: oneOf(CAMPAIGN_CHANNELS, row.channel, "sms"),
    status: oneOf(CAMPAIGN_DISPATCH_STATUSES, row.status, "pending"),
    attempts:
      typeof row.attempts === "number" && Number.isFinite(row.attempts)
        ? Math.max(0, Math.trunc(row.attempts))
        : 0,
    providerMessageId: optionalString(row.providerMessageId),
    errorCode: optionalString(row.errorCode),
    sentAt: optionalString(row.sentAt),
    createdAt: typeof row.createdAt === "string" ? row.createdAt : "",
  };
}

export interface CampaignDispatchPageData {
  items: CampaignDispatchType[];
  total: number;
  page: number;
  limit: number;
}

/** Map the paginated envelope into log state, tolerating a malformed body. */
export function readDispatchPage(payload: unknown): CampaignDispatchPageData {
  const data = (payload as { data?: unknown } | undefined)?.data;
  const meta = (payload as { meta?: Partial<PaginationMeta> } | undefined)
    ?.meta;
  const items = Array.isArray(data)
    ? data
        .map(normalizeDispatch)
        .filter((row): row is CampaignDispatchType => row !== null)
    : [];
  const total =
    typeof meta?.total === "number" && Number.isFinite(meta.total)
      ? Math.max(0, Math.trunc(meta.total))
      : 0;
  return {
    items,
    total,
    page: positiveInt(meta?.page, 1),
    limit: positiveInt(meta?.limit, CAMPAIGN_DISPATCH_PAGE_SIZE),
  };
}

/** Page arithmetic for the log; the counts come from the server total. */
export function dispatchPageInfo(
  total: number,
  page: number,
  limit: number = CAMPAIGN_DISPATCH_PAGE_SIZE,
) {
  const size = Math.max(
    1,
    Number.isFinite(limit)
      ? Math.trunc(limit)
      : CAMPAIGN_DISPATCH_PAGE_SIZE,
  );
  const safeTotal = Number.isFinite(total) ? Math.max(0, Math.trunc(total)) : 0;
  const totalPages = Math.max(1, Math.ceil(safeTotal / size));
  const safePageInput = Number.isFinite(page)
    ? Math.max(1, Math.trunc(page))
    : 1;
  return {
    totalPages,
    safePage: Math.min(safePageInput, totalPages),
  };
}

/** A complete per-status summary, zero-filled when a status is absent. */
export function dispatchCountsSummary(
  counts: CampaignDispatchCounts | null | undefined,
): CampaignDispatchCounts & { total: number } {
  const sent = Math.max(0, Math.trunc(counts?.sent ?? 0));
  const failed = Math.max(0, Math.trunc(counts?.failed ?? 0));
  const pending = Math.max(0, Math.trunc(counts?.pending ?? 0));
  return { sent, failed, pending, total: sent + failed + pending };
}

/**
 * Share of the log that reached `sent`, 0-100 rounded, for a progress bar.
 * With no rows yet the bar is empty rather than full.
 */
export function dispatchSuccessRate(
  counts: CampaignDispatchCounts | null | undefined,
): number {
  const { sent, total } = dispatchCountsSummary(counts);
  if (total === 0) return 0;
  return Math.round((sent / total) * 100);
}
