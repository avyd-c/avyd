import { formatNumber } from "@/libs/price";
import {
  CAMPAIGN_CHANNELS,
  CAMPAIGN_SEGMENTS,
  type CampaignChannel,
  type CampaignPreviewSample,
  type CampaignPreviewType,
  type CampaignSegment,
} from "./types";

/**
 * Reading `POST /campaign/preview` (#209).
 *
 * The service resolves the same audience a send would claim, so the panel
 * must never invent a number: an unreadable body is `null` (the panel says so)
 * rather than a fake zero.
 */

const nonNegativeInt = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.max(0, Math.trunc(value))
    : 0;

const oneOf = <T extends string>(
  allowed: readonly T[],
  value: unknown,
  fallback: T,
): T =>
  typeof value === "string" && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;

function normalizeSample(raw: unknown): CampaignPreviewSample | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Partial<CampaignPreviewSample>;
  if (typeof row.address !== "string" || !row.address) return null;
  return {
    customerId: typeof row.customerId === "string" ? row.customerId : null,
    name: typeof row.name === "string" ? row.name : "",
    address: row.address,
  };
}

/** The preview payload, or `null` when the body is not readable at all. */
export function readCampaignPreview(
  payload: unknown,
): CampaignPreviewType | null {
  const data = (payload as { data?: unknown } | undefined)?.data;
  if (!data || typeof data !== "object") return null;
  const row = data as Partial<CampaignPreviewType>;
  if (
    row.eligible === undefined &&
    row.optedOut === undefined &&
    row.sample === undefined
  ) {
    return null;
  }
  return {
    segment: oneOf(CAMPAIGN_SEGMENTS, row.segment, "all"),
    channel: oneOf(CAMPAIGN_CHANNELS, row.channel, "sms"),
    eligible: nonNegativeInt(row.eligible),
    optedOut: nonNegativeInt(row.optedOut),
    sample: Array.isArray(row.sample)
      ? row.sample
          .map(normalizeSample)
          .filter((sample): sample is CampaignPreviewSample => sample !== null)
      : [],
  };
}

/**
 * «۱۲ گیرنده · ۳ انصراف‌داده»: the eligible count first because it is the
 * number that will actually be sent to, the opt-out split only when it is
 * non-zero (otherwise it is noise).
 */
export function previewSplitLabel(
  preview: Pick<CampaignPreviewType, "eligible" | "optedOut">,
): string {
  const base = `${formatNumber(preview.eligible)} گیرنده`;
  return preview.optedOut > 0
    ? `${base} · ${formatNumber(preview.optedOut)} انصراف‌داده`
    : base;
}

/** Eligible + opted-out: the whole segment before the consent filter. */
export function previewSegmentSize(
  preview: Pick<CampaignPreviewType, "eligible" | "optedOut">,
): number {
  return preview.eligible + preview.optedOut;
}

export interface PreviewCampaignBody {
  campaignId?: string;
  segment?: CampaignSegment;
  channel?: CampaignChannel;
  inactiveDays?: number;
}

/** The preview body: a saved campaign wins over every inline field. */
export function buildPreviewBody(source: {
  campaignId?: string;
  segment?: CampaignSegment;
  channel?: CampaignChannel;
  inactiveDays?: number;
}): PreviewCampaignBody {
  if (source.campaignId) return { campaignId: source.campaignId };
  return {
    ...(source.segment ? { segment: source.segment } : {}),
    ...(source.channel ? { channel: source.channel } : {}),
    ...(source.inactiveDays ? { inactiveDays: source.inactiveDays } : {}),
  };
}
