"use client";

import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import {
  Bell,
  CalendarClock,
  Mail,
  Send,
  Smartphone,
  Users,
} from "lucide-react";
import Modal from "@/components/Modal";
import { Button } from "@/components/Button";
import { Badge } from "@/components/Badge";
import ConfirmDialog from "@/components/ConfirmDialog";
import { ErrorState } from "@/components/ErrorState";
import { InputField } from "@/components/forms/fields/InputField";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  previewCampaign,
  scheduleCampaign,
  sendCampaign,
  testSendCampaign,
} from "@/store/campaign/action";
import { clearPreview, clearResults } from "@/store/campaign/campaignSlice";
import { formatNumber } from "@/libs/price";
import { notifyError, notifySuccess } from "@/libs/toast";
import { formatFaDateTime } from "@/features/order/constants";
import type { CampaignChannel, CampaignType } from "../types";
import {
  campaignStatusLabel,
  campaignStatusTone,
  channelLabel,
  failedReasonLabel,
  inactiveDaysLabel,
  segmentLabel,
  segmentNeedsInactiveDays,
} from "../labels";
import { buildPreviewBody, previewSplitLabel } from "../preview";
import {
  buildScheduleBody,
  buildTestSendBody,
  testAddressProblem,
} from "../schemas";
import {
  SCHEDULE_PROBLEM_MESSAGES,
  canCancelSchedule,
  canScheduleCampaign,
  canSendCampaign,
  scheduleProblem,
  toDatetimeLocal,
} from "../schedule";

const CHANNEL_ICONS: Record<CampaignChannel, typeof Send> = {
  sms: Smartphone,
  email: Mail,
  push: Bell,
};

/** One number of the audience preview. */
function PreviewStat({
  label,
  value,
  accent = "neutral",
}: {
  label: string;
  value: number;
  accent?: "brand" | "warning" | "neutral";
}) {
  const tone =
    accent === "brand"
      ? "border-ember-500/30 bg-ember-50 dark:bg-ember-500/10 text-ember-700 dark:text-ember-100"
      : accent === "warning"
        ? "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300"
        : "border-stone-200 dark:border-white/10 bg-stone-50 dark:bg-white/5 text-stone-700 dark:text-stone-200";
  return (
    <div className={`min-w-0 rounded-xl border p-3 ${tone}`}>
      <p className="text-xs opacity-80">{label}</p>
      <p className="mt-1 text-xl font-bold">{formatNumber(value)}</p>
    </div>
  );
}

/**
 * Audience preview + the three delivery actions of one campaign (#209):
 * test send to one address, schedule (or cancel) a future send, and the bulk
 * send behind a confirmation. The preview is the live resolution a send would
 * claim, so the owner always sees who would receive the message first.
 */
export function CampaignPreviewModal({
  campaign,
  onClose,
  onSent,
}: {
  campaign: CampaignType;
  onClose: () => void;
  /** The page reloads its page after a send so the row is server truth. */
  onSent?: () => void;
}) {
  const dispatch = useAppDispatch();
  const preview = useAppSelector((state) => state.campaign.preview);
  const acting = useAppSelector((state) => state.campaign.actingId);
  const lastSend = useAppSelector((state) => state.campaign.lastSend);
  const lastTest = useAppSelector((state) => state.campaign.lastTest);
  const busy = acting === campaign._id;
  const ChannelIcon = CHANNEL_ICONS[campaign.channel];

  const [confirmSend, setConfirmSend] = useState(false);

  const testForm = useForm<{ address: string }>({
    defaultValues: { address: "" },
  });
  const scheduleForm = useForm<{ scheduledAt: string }>({
    defaultValues: { scheduledAt: toDatetimeLocal(campaign.scheduledAt) },
  });

  const loadPreview = () => {
    dispatch(previewCampaign(buildPreviewBody(campaign._id)));
  };

  useEffect(() => {
    loadPreview();
    return () => {
      dispatch(clearPreview());
      dispatch(clearResults());
    };
    // One preview per opened campaign; the campaign id is the identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch, campaign._id]);

  useEffect(() => {
    scheduleForm.reset({ scheduledAt: toDatetimeLocal(campaign.scheduledAt) });
  }, [campaign.scheduledAt, scheduleForm]);

  const onTestSend = async ({ address }: { address: string }) => {
    const problem = testAddressProblem(campaign.channel, address);
    if (problem) {
      testForm.setError("address", { message: problem });
      return;
    }
    testForm.clearErrors("address");
    try {
      const res = await dispatch(
        testSendCampaign(
          buildTestSendBody(campaign._id, campaign.channel, address),
        ),
      ).unwrap();
      // A provider failure resolves 200 with campaign.test_send_failed: the
      // wire must not paint it green.
      if (res.data?.failed) {
        notifyError(res.message, "ارسال آزمایشی ناموفق بود");
      } else {
        notifySuccess(res.message, "پیام آزمایشی ارسال شد");
      }
    } catch (err) {
      notifyError(err);
    }
  };

  const onSchedule = async () => {
    const { scheduledAt } = scheduleForm.getValues();
    const problem = scheduleProblem(scheduledAt);
    if (problem) {
      scheduleForm.setError("scheduledAt", {
        message: SCHEDULE_PROBLEM_MESSAGES[problem],
      });
      return;
    }
    scheduleForm.clearErrors("scheduledAt");
    try {
      const res = await dispatch(
        scheduleCampaign(buildScheduleBody(campaign._id, scheduledAt)),
      ).unwrap();
      notifySuccess(res.message, "کمپین زمان‌بندی شد");
    } catch (err) {
      notifyError(err);
    }
  };

  const onCancelSchedule = async () => {
    try {
      const res = await dispatch(
        scheduleCampaign({ campaignId: campaign._id }),
      ).unwrap();
      notifySuccess(res.message, "زمان‌بندی لغو شد");
    } catch (err) {
      notifyError(err);
    }
  };

  const onSend = async () => {
    try {
      const res = await dispatch(sendCampaign(campaign._id)).unwrap();
      if (res.data?.status === "sent") {
        notifySuccess(res.message, "کمپین ارسال شد");
      } else {
        notifyError(res.message ?? "ارسال کمپین کامل نشد");
      }
      onSent?.();
    } catch (err) {
      notifyError(err);
    } finally {
      setConfirmSend(false);
    }
  };

  return (
    <>
      <Modal
        isOpen
        onClose={onClose}
        title="پیش‌نمایش و ارسال کمپین"
        maxWidth="max-w-xl"
        mobileSheet
      >
        <div className="space-y-5">
          {/* The campaign itself */}
          <div className="rounded-xl border border-stone-200 dark:border-white/10 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <ChannelIcon size={18} className="shrink-0 text-ember-600 dark:text-ember-200" />
              <p className="min-w-0 flex-1 truncate font-semibold text-stone-900 dark:text-stone-100">
                {campaign.name}
              </p>
              <Badge tone={campaignStatusTone(campaign.status)}>
                {campaignStatusLabel(campaign.status)}
              </Badge>
            </div>
            <div className="mt-2 flex flex-wrap gap-2 text-xs text-stone-500 dark:text-stone-400">
              <span>{channelLabel(campaign.channel)}</span>
              <span aria-hidden="true">·</span>
              <span>{segmentLabel(campaign.segment)}</span>
              {segmentNeedsInactiveDays(campaign.segment) && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>پنجره {inactiveDaysLabel(campaign.inactiveDays)}</span>
                </>
              )}
            </div>
            <p className="mt-2 whitespace-pre-wrap break-words text-sm text-stone-600 dark:text-stone-300">
              {campaign.body}
            </p>
            {failedReasonLabel(campaign.failedReason) && (
              <p className="mt-2 text-xs text-red-600 dark:text-red-400">
                آخرین خطا: {failedReasonLabel(campaign.failedReason)}
              </p>
            )}
          </div>

          {/* Live audience */}
          <section aria-labelledby="campaign-preview-audience">
            <h4
              id="campaign-preview-audience"
              className="mb-2 flex items-center gap-2 text-sm font-semibold text-stone-900 dark:text-stone-100"
            >
              <Users size={16} className="text-ember-600 dark:text-ember-200" />
              مخاطبان این ارسال
            </h4>

            {preview.pending && (
              <p className="py-4 text-center text-sm text-stone-500 dark:text-stone-400">
                در حال محاسبه مخاطبان...
              </p>
            )}

            {!preview.pending && !!preview.error && (
              <ErrorState
                compact
                error={preview.error}
                message="محاسبه مخاطبان انجام نشد"
                onRetry={loadPreview}
              />
            )}

            {!preview.pending && preview.data && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <PreviewStat
                    label="گیرنده"
                    value={preview.data.eligible}
                    accent="brand"
                  />
                  <PreviewStat
                    label="انصراف‌داده"
                    value={preview.data.optedOut}
                    accent="warning"
                  />
                </div>
                {/* No «کل بخش» tile: eligible + optedOut is not the segment
                    size for email (eligible excludes customers without an
                    address, optedOut does not). */}
                <p className="text-xs text-stone-500 dark:text-stone-400">
                  {previewSplitLabel(preview.data)}
                  {campaign.channel === "push" &&
                    " · برای اعلان پوش، گیرنده دستگاه‌های ثبت‌شده این کسب‌وکار است و بخش فقط متن را شکل می‌دهد."}
                </p>

                {preview.data.sample.length > 0 ? (
                  <ul className="divide-y divide-stone-100 dark:divide-white/5 rounded-xl border border-stone-200 dark:border-white/10">
                    {preview.data.sample.map((sample, index) => (
                      <li
                        key={`${sample.customerId ?? "device"}-${index}`}
                        className="flex items-center justify-between gap-3 px-3 py-2 text-sm"
                      >
                        <span className="min-w-0 truncate text-stone-700 dark:text-stone-200">
                          {sample.name || "بدون نام"}
                        </span>
                        <span
                          dir="ltr"
                          className="max-w-[55%] shrink-0 truncate text-xs text-stone-500 dark:text-stone-400"
                        >
                          {sample.address}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-stone-500 dark:text-stone-400">
                    نمونه‌ای برای نمایش نیست.
                  </p>
                )}
              </div>
            )}
          </section>

          {/* Test send */}
          <section
            aria-labelledby="campaign-preview-test"
            className="rounded-xl border border-stone-200 dark:border-white/10 p-3"
          >
            <h4
              id="campaign-preview-test"
              className="mb-2 flex items-center gap-2 text-sm font-semibold text-stone-900 dark:text-stone-100"
            >
              <Send size={16} className="text-ember-600 dark:text-ember-200" />
              ارسال آزمایشی
            </h4>
            <form
              onSubmit={testForm.handleSubmit(onTestSend)}
              className="space-y-3"
              noValidate
            >
              {campaign.channel === "push" ? (
                <p className="text-xs text-stone-500 dark:text-stone-400">
                  پیام آزمایشی به دستگاه‌های پوش ثبت‌شده همین کسب‌وکار می‌رود.
                </p>
              ) : (
                <InputField
                  control={testForm.control}
                  name="address"
                  label={
                    campaign.channel === "email"
                      ? "نشانی ایمیل آزمایشی"
                      : "شماره موبایل آزمایشی"
                  }
                  placeholder={
                    campaign.channel === "email"
                      ? "owner@example.com"
                      : "09123456789"
                  }
                  dir="ltr"
                  inputMode={campaign.channel === "email" ? "email" : "tel"}
                />
              )}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0 text-xs text-stone-500 dark:text-stone-400">
                  {lastTest
                    ? `نتیجه: ${formatNumber(lastTest.sent)} ارسال، ${formatNumber(lastTest.failed)} ناموفق`
                    : "این پیام در تاریخچه ارسال ثبت نمی‌شود."}
                </span>
                <Button
                  type="submit"
                  size="sm"
                  variant="outline"
                  disabled={busy || testForm.formState.isSubmitting}
                >
                  {busy ? "در حال ارسال..." : "ارسال آزمایشی"}
                </Button>
              </div>
            </form>
          </section>

          {/* Schedule: hidden once the campaign is sending/sent, where the
              server can only answer already_sending / already_sent. */}
          {canScheduleCampaign(campaign.status) && (
          <section
            aria-labelledby="campaign-preview-schedule"
            className="rounded-xl border border-stone-200 dark:border-white/10 p-3"
          >
            <h4
              id="campaign-preview-schedule"
              className="mb-2 flex items-center gap-2 text-sm font-semibold text-stone-900 dark:text-stone-100"
            >
              <CalendarClock
                size={16}
                className="text-ember-600 dark:text-ember-200"
              />
              زمان‌بندی
            </h4>
            <p className="mb-2 text-xs text-stone-500 dark:text-stone-400">
              {campaign.scheduledAt
                ? `ارسال برای ${formatFaDateTime(campaign.scheduledAt)} تنظیم شده است.`
                : "بدون زمان‌بندی؛ ارسال فقط با دکمه فوری انجام می‌شود."}
            </p>
            <form
              className="space-y-3"
              noValidate
              onSubmit={(event) => {
                event.preventDefault();
                void onSchedule();
              }}
            >
              <InputField
                control={scheduleForm.control}
                name="scheduledAt"
                label="زمان ارسال"
                type="datetime-local"
                dir="ltr"
              />
              <div className="flex flex-wrap justify-end gap-2">
                {canCancelSchedule(campaign) && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={onCancelSchedule}
                  >
                    لغو زمان‌بندی
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={onSchedule}
                >
                  {campaign.scheduledAt ? "تغییر زمان‌بندی" : "زمان‌بندی"}
                </Button>
              </div>
            </form>
          </section>
          )}

          {/* The bulk send */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-200 dark:border-white/10 pt-4">
            <span className="min-w-0 text-xs text-stone-500 dark:text-stone-400">
              {lastSend
                ? `آخرین ارسال: ${formatNumber(lastSend.sent)} موفق، ${formatNumber(lastSend.failed)} ناموفق، ${formatNumber(lastSend.skipped)} رد‌شده`
                : canSendCampaign(campaign.status)
                  ? "پس از تأیید، پیام برای همه گیرندگان ارسال می‌شود."
                  : "این کمپین دیگر قابل ارسال نیست."}
            </span>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" onClick={onClose}>
                بستن
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={busy || !canSendCampaign(campaign.status)}
                onClick={() => setConfirmSend(true)}
                className="gap-2"
              >
                <Send size={16} />
                {busy ? "در حال ارسال..." : "ارسال فوری"}
              </Button>
            </div>
          </div>
        </div>
      </Modal>

      {/* After the Modal on purpose: both are z-50 portals, so the later one
          in the tree is the one that paints on top. */}
      <ConfirmDialog
        isOpen={confirmSend}
        tone="default"
        title="ارسال فوری کمپین"
        description={
          <span className="space-y-2 block">
            <span className="block">
              «{campaign.name}» از راه {channelLabel(campaign.channel)} برای
              همه گیرندگان فعلی بخش «{segmentLabel(campaign.segment)}» ارسال
              می‌شود.
            </span>
            <span className="block font-medium text-amber-700 dark:text-amber-300">
              این عملیات قابل بازگشت نیست؛ برای هر گیرنده یک پیام واقعی
              (و در پیامک، هزینه) ثبت می‌شود.
            </span>
          </span>
        }
        confirmText={busy ? "در حال ارسال..." : "بله، ارسال کن"}
        cancelText="لغو"
        pending={busy}
        onConfirm={onSend}
        onCancel={() => setConfirmSend(false)}
      />
    </>
  );
}
