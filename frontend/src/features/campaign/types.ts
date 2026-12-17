/**
 * Campaign wire types (#209).
 *
 * The backend's `campaign.constants.ts` is the source of these unions; the
 * frontend repeats them because the two apps share no package. Every list is a
 * const array + derived union, never a TypeScript `enum`.
 */

export const CAMPAIGN_CHANNELS = ["sms", "email", "push"] as const;
export type CampaignChannel = (typeof CAMPAIGN_CHANNELS)[number];

export const CAMPAIGN_SEGMENTS = [
  "all",
  "loyal",
  "inactive",
  "debtors",
] as const;
export type CampaignSegment = (typeof CAMPAIGN_SEGMENTS)[number];

export const CAMPAIGN_STATUSES = [
  "draft",
  "scheduled",
  "sending",
  "sent",
  "failed",
] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];

export const CAMPAIGN_DISPATCH_STATUSES = [
  "pending",
  "sent",
  "failed",
] as const;
export type CampaignDispatchStatus =
  (typeof CAMPAIGN_DISPATCH_STATUSES)[number];

/** Mirrors `INACTIVE_DAYS_MAX` in the backend constants. */
export const INACTIVE_DAYS_MAX = 3650;
/** Mirrors `DEFAULT_INACTIVE_DAYS`: the window used when unset. */
export const DEFAULT_INACTIVE_DAYS = 30;

export const CAMPAIGN_NAME_MAX = 120;
export const CAMPAIGN_BODY_MAX = 2000;

export interface CampaignDispatchCounts {
  pending: number;
  sent: number;
  failed: number;
}

/** One campaign row (`CampaignResponse` plus the wire `_id`). */
export interface CampaignType {
  _id: string;
  id: string;
  name: string;
  channel: CampaignChannel;
  body: string;
  segment: CampaignSegment;
  inactiveDays: number | null;
  status: CampaignStatus;
  scheduledAt: string | null;
  sentAt: string | null;
  /** i18n key of the last failure; empty when there is none. */
  failedReason: string;
  createdAt: string;
  updatedAt: string;
  /** Only on `GET /campaign/:id`; the per-status delivery counts. */
  dispatchCounts?: CampaignDispatchCounts;
}

/** One recipient row of a campaign's delivery log. */
export interface CampaignDispatchType {
  _id: string;
  id: string;
  customerId: string | null;
  /** Phone/email as stored; a push endpoint arrives already masked. */
  recipient: string;
  channel: CampaignChannel;
  status: CampaignDispatchStatus;
  attempts: number;
  providerMessageId: string | null;
  errorCode: string | null;
  sentAt: string | null;
  createdAt: string;
}

export interface CampaignPreviewSample {
  customerId: string | null;
  name: string;
  address: string;
}

/** The live audience resolution; nothing is written by a preview. */
export interface CampaignPreviewType {
  segment: CampaignSegment;
  channel: CampaignChannel;
  /** Addresses that would receive the message (opt-outs excluded). */
  eligible: number;
  /** Customers of the segment excluded by their opt-out flag. */
  optedOut: number;
  sample: CampaignPreviewSample[];
}

/** The outcome of one bulk send (or retry). */
export interface CampaignSendResult {
  campaignId: string;
  status: "sent" | "failed";
  sent: number;
  failed: number;
  skipped: number;
}

/** The outcome of a test message to one address. */
export interface CampaignTestSendResult {
  sent: number;
  failed: number;
}
