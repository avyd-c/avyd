import { z } from "zod";
import { normalizeDigits } from "@/libs/price";
import {
  CAMPAIGN_BODY_MAX,
  CAMPAIGN_CHANNELS,
  CAMPAIGN_NAME_MAX,
  CAMPAIGN_SEGMENTS,
  DEFAULT_INACTIVE_DAYS,
  INACTIVE_DAYS_MAX,
  type CampaignChannel,
  type CampaignSegment,
  type CampaignType,
} from "./types";
import { toScheduleISO } from "./schedule";

/**
 * The campaign builder schema (#209), shared by create and edit: `id` is set
 * only when editing, exactly like the customer profile form.
 *
 * The inactive window is required for the `inactive` segment and ignored for
 * every other one (the backend stores null there), so the refinement only
 * fires when the segment actually uses it.
 */
export const campaignFormSchema = z
  .object({
    id: z.string().optional(),
    name: z
      .string()
      .trim()
      .min(1, "نام کمپین را وارد کنید")
      .max(CAMPAIGN_NAME_MAX, "نام کمپین حداکثر ۱۲۰ نویسه است"),
    channel: z.enum(CAMPAIGN_CHANNELS),
    segment: z.enum(CAMPAIGN_SEGMENTS),
    inactiveDays: z.number().int("تعداد روز باید عدد صحیح باشد").optional(),
    body: z
      .string()
      .trim()
      .min(1, "متن پیام را وارد کنید")
      .max(CAMPAIGN_BODY_MAX, "متن پیام حداکثر ۲۰۰۰ نویسه است"),
  })
  .superRefine((values, ctx) => {
    if (
      values.segment === "inactive" &&
      (values.inactiveDays === undefined || values.inactiveDays < 1)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["inactiveDays"],
        message: "برای بخش «غیرفعال»، تعداد روز را وارد کنید.",
      });
    }
    if (
      values.segment === "inactive" &&
      values.inactiveDays !== undefined &&
      values.inactiveDays > INACTIVE_DAYS_MAX
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["inactiveDays"],
        message: "حداکثر ۳۶۵۰ روز",
      });
    }
  });

export type CampaignFormValues = z.output<typeof campaignFormSchema>;
export type CampaignFormInput = z.input<typeof campaignFormSchema>;
// Use as: useForm<CampaignFormInput, unknown, CampaignFormValues>

/** Form defaults for a new campaign or an existing one being edited. */
export function campaignFormDefaults(
  campaign?: CampaignType,
): CampaignFormInput {
  return {
    id: campaign?.id ?? "",
    name: campaign?.name ?? "",
    channel: campaign?.channel ?? "sms",
    segment: campaign?.segment ?? "all",
    inactiveDays: campaign?.inactiveDays ?? DEFAULT_INACTIVE_DAYS,
    body: campaign?.body ?? "",
  };
}

export interface CreateCampaignBody {
  name: string;
  channel: CampaignChannel;
  body: string;
  segment: CampaignSegment;
  inactiveDays?: number;
}

export interface UpdateCampaignBody extends Partial<CreateCampaignBody> {
  id: string;
}

/** Exact `CreateCampaignDto` body; `inactiveDays` only for its segment. */
export function buildCreateCampaignBody(
  values: CampaignFormValues,
): CreateCampaignBody {
  return {
    name: values.name,
    channel: values.channel,
    body: values.body,
    segment: values.segment,
    ...(values.segment === "inactive" && values.inactiveDays
      ? { inactiveDays: values.inactiveDays }
      : {}),
  };
}

/** Exact `UpdateCampaignDto` body. Every editable field travels. */
export function buildUpdateCampaignBody(
  values: CampaignFormValues & { id: string },
): UpdateCampaignBody {
  return {
    id: values.id,
    name: values.name,
    channel: values.channel,
    body: values.body,
    segment: values.segment,
    ...(values.segment === "inactive" && values.inactiveDays
      ? { inactiveDays: values.inactiveDays }
      : {}),
  };
}

/**
 * The one normalisation a test address gets before it is validated AND sent,
 * so the two can never disagree: sms keeps digits only (Persian/Arabic digits
 * folded to Latin, spaces, dashes and a leading `+` dropped — the backend
 * accepts plain digits), email keeps the trimmed text, push has no address.
 */
export function normalizeTestAddress(
  channel: CampaignChannel,
  address: string,
): string {
  const trimmed = address.trim();
  if (channel === "push") return "";
  if (channel === "sms") return normalizeDigits(trimmed);
  return trimmed;
}

/**
 * The address rule of a test send, mirrored from the backend: push goes to
 * the business's own devices and ignores the address, sms wants digits,
 * email wants a mail shape. Persian message, or null when it may send.
 * Validates exactly the string `buildTestSendBody` would send.
 */
export function testAddressProblem(
  channel: CampaignChannel,
  address: string,
): string | null {
  if (channel === "push") return null;
  const value = normalizeTestAddress(channel, address);
  if (!value) return "نشانی آزمایشی را وارد کنید.";
  if (channel === "sms" && !/^\d{8,15}$/.test(value)) {
    return "شماره موبایل معتبر نیست.";
  }
  if (channel === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
    return "نشانی ایمیل معتبر نیست.";
  }
  return null;
}

/** Exact `TestSendCampaignDto` body: no address for push, none when blank. */
export function buildTestSendBody(
  campaignId: string,
  channel: CampaignChannel,
  address: string,
): { campaignId: string; address?: string } {
  const clean = normalizeTestAddress(channel, address);
  return {
    campaignId,
    ...(channel !== "push" && clean ? { address: clean } : {}),
  };
}

/** Exact `ScheduleCampaignDto` body; an empty value cancels the schedule. */
export function buildScheduleBody(
  campaignId: string,
  datetimeLocal: string,
): { campaignId: string; scheduledAt?: string } {
  const iso = toScheduleISO(datetimeLocal);
  return { campaignId, ...(iso ? { scheduledAt: iso } : {}) };
}
