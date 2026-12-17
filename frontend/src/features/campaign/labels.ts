import type { DsTone } from "@/libs/ds";
import { formatNumber } from "@/libs/price";
import type {
  CampaignChannel,
  CampaignDispatchStatus,
  CampaignSegment,
  CampaignStatus,
} from "./types";

/**
 * Persian labels and status tones for the campaign vocabulary (#209).
 *
 * Pure text + tone maps only, so they are unit-testable without a DOM. The
 * tone maps are explicit per status (like `orderStatusToTone`), never the
 * generic `dsToneFromStatus`, which maps every unknown word to `info`.
 */

export const CAMPAIGN_CHANNEL_LABELS: Record<CampaignChannel, string> = {
  sms: "پیامک",
  email: "ایمیل",
  push: "اعلان پوش",
};

export const CAMPAIGN_SEGMENT_LABELS: Record<CampaignSegment, string> = {
  all: "همه مشتریان",
  loyal: "مشتریان وفادار",
  inactive: "مشتریان غیرفعال",
  debtors: "بدهکاران",
};

export const CAMPAIGN_STATUS_LABELS: Record<CampaignStatus, string> = {
  draft: "پیش‌نویس",
  scheduled: "زمان‌بندی‌شده",
  sending: "در حال ارسال",
  sent: "ارسال‌شده",
  failed: "ناموفق",
};

export const CAMPAIGN_DISPATCH_STATUS_LABELS: Record<
  CampaignDispatchStatus,
  string
> = {
  pending: "در انتظار",
  sent: "ارسال شد",
  failed: "ناموفق",
};

const CAMPAIGN_STATUS_TONES: Record<CampaignStatus, DsTone> = {
  draft: "neutral",
  scheduled: "info",
  sending: "warning",
  sent: "success",
  failed: "danger",
};

const DISPATCH_STATUS_TONES: Record<CampaignDispatchStatus, DsTone> = {
  pending: "neutral",
  sent: "success",
  failed: "danger",
};

/** Label for a known key; an unknown wire value is echoed, never hidden. */
function labelFor<K extends string>(
  labels: Record<K, string>,
  value: string,
): string {
  return (labels as Record<string, string>)[value] ?? value;
}

export function channelLabel(value: string): string {
  return labelFor(CAMPAIGN_CHANNEL_LABELS, value);
}

export function segmentLabel(value: string): string {
  return labelFor(CAMPAIGN_SEGMENT_LABELS, value);
}

export function campaignStatusLabel(value: string): string {
  return labelFor(CAMPAIGN_STATUS_LABELS, value);
}

export function dispatchStatusLabel(value: string): string {
  return labelFor(CAMPAIGN_DISPATCH_STATUS_LABELS, value);
}

export function campaignStatusTone(status: CampaignStatus): DsTone {
  return CAMPAIGN_STATUS_TONES[status] ?? "neutral";
}

export function dispatchStatusTone(
  status: CampaignDispatchStatus,
): DsTone {
  return DISPATCH_STATUS_TONES[status] ?? "neutral";
}

/**
 * The inactive window only means something for the `inactive` segment; the
 * form hides the field and the create body drops it for every other one.
 */
export function segmentNeedsInactiveDays(segment: CampaignSegment): boolean {
  return segment === "inactive";
}

/** «۳۰ روز» for a stored window, the default note when unset. */
export function inactiveDaysLabel(days: number | null | undefined): string {
  if (typeof days !== "number" || !Number.isFinite(days) || days <= 0) {
    return "پیش‌فرض";
  }
  return `${formatNumber(days)} روز`;
}

/**
 * The backend stores an i18n key in `failedReason` (`campaign.send_failed`,
 * …), never a rendered sentence. This is the one place that turns those keys
 * into Persian copy; an unknown key-like value is hidden (`null`) instead of
 * printing «campaign.something» to the owner. A plain non-key message is
 * echoed as-is. Keep the map in sync with backend/src/i18n/fa/campaign.json.
 */
const FAILURE_REASON_LABELS: Record<string, string> = {
  "campaign.send_failed": "ارسال برای همه گیرندگان انجام نشد.",
  "campaign.no_recipients": "مخاطبی برای این کمپین پیدا نشد.",
};

const I18N_KEY_SHAPE = /^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$/i;

export function failedReasonLabel(reason: string | null | undefined): string | null {
  const trimmed = reason?.trim();
  if (!trimmed) return null;
  if (I18N_KEY_SHAPE.test(trimmed)) {
    return FAILURE_REASON_LABELS[trimmed] ?? null;
  }
  return trimmed;
}
