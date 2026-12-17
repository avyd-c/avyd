import type { PaginationMeta } from "@/types/api";
import {
  classifyLoad,
  loadErrorMessage,
  type LoadState,
} from "@/features/dashboard/load-state";
import {
  CAMPAIGN_CHANNELS,
  CAMPAIGN_SEGMENTS,
  CAMPAIGN_STATUSES,
  type CampaignChannel,
  type CampaignStatus,
  type CampaignType,
} from "./types";

/**
 * Server-side paging for `GET /campaign` (#209).
 *
 * Wire (`ListCampaignsDto` extends `PaginationQueryDto`): query `page` >= 1,
 * `limit` 1..100, optional `status` and `channel` filters. The response is a
 * paginated envelope: `data` is the page and `meta` carries
 * `{ page, limit, total, totalPages }`, so the real total governs the page
 * count, never `items.length`.
 */
export const CAMPAIGN_PAGE_SIZE = 10;
const MAX_CAMPAIGN_PAGE_SIZE = 100;

const positiveInt = (value: number | undefined, fallback: number) =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.max(1, Math.trunc(value))
    : fallback;

export interface CampaignListArgs {
  page?: number;
  limit?: number;
  status?: CampaignStatus | null;
  channel?: CampaignChannel | null;
}

export interface CampaignListQuery {
  page: number;
  limit: number;
  status?: CampaignStatus;
  channel?: CampaignChannel;
}

/** Exact query params for the list request — no undeclared fields. */
export function buildCampaignListQuery({
  page,
  limit,
  status,
  channel,
}: CampaignListArgs = {}): CampaignListQuery {
  return {
    page: positiveInt(page, 1),
    limit: Math.min(
      MAX_CAMPAIGN_PAGE_SIZE,
      positiveInt(limit, CAMPAIGN_PAGE_SIZE),
    ),
    ...(status ? { status } : {}),
    ...(channel ? { channel } : {}),
  };
}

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

/**
 * One wire row → the UI type. `_id` is the legacy key the rest of the app
 * reads; `id` is always sent too. Rows with no id at all are dropped by the
 * caller instead of crashing the list.
 */
export function normalizeCampaign(raw: unknown): CampaignType | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Partial<CampaignType>;
  const id =
    typeof row._id === "string" && row._id
      ? row._id
      : typeof row.id === "string"
        ? row.id
        : "";
  if (!id) return null;
  const inactiveDays =
    typeof row.inactiveDays === "number" &&
    Number.isFinite(row.inactiveDays) &&
    row.inactiveDays > 0
      ? Math.trunc(row.inactiveDays)
      : null;
  return {
    _id: id,
    id: typeof row.id === "string" && row.id ? row.id : id,
    name: typeof row.name === "string" ? row.name : "",
    channel: oneOf(CAMPAIGN_CHANNELS, row.channel, "sms"),
    body: typeof row.body === "string" ? row.body : "",
    segment: oneOf(CAMPAIGN_SEGMENTS, row.segment, "all"),
    inactiveDays,
    status: oneOf(CAMPAIGN_STATUSES, row.status, "draft"),
    scheduledAt: optionalString(row.scheduledAt),
    sentAt: optionalString(row.sentAt),
    failedReason: typeof row.failedReason === "string" ? row.failedReason : "",
    createdAt: typeof row.createdAt === "string" ? row.createdAt : "",
    updatedAt: typeof row.updatedAt === "string" ? row.updatedAt : "",
    ...(row.dispatchCounts && typeof row.dispatchCounts === "object"
      ? { dispatchCounts: row.dispatchCounts }
      : {}),
  };
}

export interface CampaignPageData {
  items: CampaignType[];
  total: number;
  page: number;
  limit: number;
}

/** Map the envelope into list state, tolerating missing/malformed data. */
export function readCampaignPage(payload: unknown): CampaignPageData {
  const data = (payload as { data?: unknown } | undefined)?.data;
  const meta = (payload as { meta?: Partial<PaginationMeta> } | undefined)
    ?.meta;
  const items = Array.isArray(data)
    ? data
        .map(normalizeCampaign)
        .filter((campaign): campaign is CampaignType => campaign !== null)
    : [];
  const total =
    typeof meta?.total === "number" && Number.isFinite(meta.total)
      ? Math.max(0, Math.trunc(meta.total))
      : 0;
  return {
    items,
    total,
    page: positiveInt(meta?.page, 1),
    limit: positiveInt(meta?.limit, CAMPAIGN_PAGE_SIZE),
  };
}

/** Page arithmetic from the server total; `safePage` keeps the UI in range. */
export function campaignPageInfo(
  total: number,
  page: number,
  limit: number = CAMPAIGN_PAGE_SIZE,
) {
  const size = Math.min(
    MAX_CAMPAIGN_PAGE_SIZE,
    positiveInt(limit, CAMPAIGN_PAGE_SIZE),
  );
  const safeTotal = Number.isFinite(total) ? Math.max(0, Math.trunc(total)) : 0;
  const totalPages = Math.max(1, Math.ceil(safeTotal / size));
  return {
    totalPages,
    safePage: Math.min(positiveInt(page, 1), totalPages),
  };
}

/** A settled list fetch: state plus the Persian message only when there is one. */
export interface CampaignListView {
  state: LoadState;
  message: string | null;
}

export const CAMPAIGNS_ERROR_FALLBACK = "دریافت کمپین‌ها انجام نشد";

/**
 * One render decision for the list: a failure is never painted as
 * «کمپینی وجود ندارد», and a failed refresh over existing rows stays `stale`
 * instead of wiping them.
 */
export function campaignListView({
  pending,
  error,
  count,
}: {
  pending: boolean;
  error: unknown;
  count: number;
}): CampaignListView {
  const state = classifyLoad({ pending, error, count });
  return {
    state,
    message:
      state === "error" || state === "stale"
        ? loadErrorMessage(error, CAMPAIGNS_ERROR_FALLBACK)
        : null,
  };
}
