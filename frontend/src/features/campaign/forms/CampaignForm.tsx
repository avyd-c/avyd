"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  buildCreateCampaignBody,
  buildUpdateCampaignBody,
  campaignFormDefaults,
  campaignFormSchema,
  type CampaignFormInput,
  type CampaignFormValues,
} from "../schemas";
import { InputField } from "@/components/forms/fields/InputField";
import { SelectInput } from "@/components/forms/fields/SelectField";
import { TextareaField } from "@/components/forms/fields/TextareaField";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { createCampaign, updateCampaign } from "@/store/campaign/action";
import type { CampaignType } from "../types";
import {
  CAMPAIGN_BODY_MAX,
  CAMPAIGN_CHANNELS,
  CAMPAIGN_NAME_MAX,
  CAMPAIGN_SEGMENTS,
} from "../types";
import {
  CAMPAIGN_CHANNEL_LABELS,
  CAMPAIGN_SEGMENT_LABELS,
  segmentNeedsInactiveDays,
} from "../labels";
import { notifyError, notifySuccess } from "@/libs/toast";
import { applyFieldErrors } from "@/libs/api-errors";
import { formatNumber } from "@/libs/price";

const CHANNEL_OPTIONS = CAMPAIGN_CHANNELS.map((value) => ({
  value,
  label: CAMPAIGN_CHANNEL_LABELS[value],
}));

const SEGMENT_OPTIONS = CAMPAIGN_SEGMENTS.map((value) => ({
  value,
  label: CAMPAIGN_SEGMENT_LABELS[value],
}));

/**
 * Create and edit share one form: a campaign on screen means the id travels in
 * the body and the submit hits `POST /campaign/update`; absent means
 * `POST /campaign/create`. The inactive window is only rendered for the
 * segment that uses it.
 */
export function CampaignForm({
  campaign,
  onDone,
}: {
  campaign?: CampaignType;
  onDone: () => void;
}) {
  const dispatch = useAppDispatch();
  const pending = useAppSelector((state) => state.campaign.pending);

  const form = useForm<CampaignFormInput, unknown, CampaignFormValues>({
    resolver: zodResolver(campaignFormSchema),
    defaultValues: campaignFormDefaults(campaign),
    mode: "onChange",
  });

  const segment = form.watch("segment") ?? "all";

  const onSubmit = async (values: CampaignFormValues) => {
    try {
      const res = values.id
        ? await dispatch(
            updateCampaign(buildUpdateCampaignBody({ ...values, id: values.id })),
          ).unwrap()
        : await dispatch(createCampaign(buildCreateCampaignBody(values))).unwrap();
      notifySuccess(
        res.message,
        campaign ? "کمپین به‌روزرسانی شد" : "کمپین ساخته شد",
      );
      onDone();
    } catch (err) {
      applyFieldErrors(err, form);
      notifyError(err);
    }
  };

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} noValidate>
      <div className="space-y-4">
        <InputField
          control={form.control}
          name="name"
          label="نام کمپین"
          requirement="required"
          placeholder="مثلاً تخفیف آخر هفته"
        />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <SelectInput
            control={form.control}
            name="channel"
            label="کانال ارسال"
            requirement="required"
            options={CHANNEL_OPTIONS}
          />
          <SelectInput
            control={form.control}
            name="segment"
            label="بخش مشتریان"
            requirement="required"
            options={SEGMENT_OPTIONS}
          />
        </div>
        {segmentNeedsInactiveDays(segment) && (
          <InputField
            control={form.control}
            name="inactiveDays"
            label="چند روز غیرفعال؟"
            requirement="required"
            type="number"
            dir="ltr"
            inputMode="numeric"
            placeholder="۳۰"
          />
        )}
        <TextareaField
          control={form.control}
          name="body"
          label="متن پیام"
          requirement="required"
          maxLength={CAMPAIGN_BODY_MAX}
          rows={6}
          hint={`متن برای هر کانال (پیامک، ایمیل، اعلان پوش) بازنویسی می‌شود؛ حداکثر ${formatNumber(CAMPAIGN_BODY_MAX)} نویسه.`}
          placeholder="سلام {نام}، این هفته ۲۰٪ تخفیف روی منوی شماست…"
        />
        <p className="text-xs text-stone-500 dark:text-stone-400">
          کمپین به‌صورت پیش‌نویس ساخته می‌شود؛ پیش از ارسال، مخاطبان را
          پیش‌نمایش می‌بینید. سقف سرور: {formatNumber(CAMPAIGN_NAME_MAX)} نویسه
          برای نام و {formatNumber(CAMPAIGN_BODY_MAX)} نویسه برای متن.
        </p>
      </div>
      <div className="flex justify-end gap-2 border-t border-stone-200 dark:border-white/10 pt-4 mt-5">
        <button
          type="button"
          onClick={onDone}
          className="px-4 py-2 text-sm rounded-xl bg-white dark:bg-night-800 border border-stone-300 dark:border-white/10 text-stone-700 dark:text-stone-200 hover:border-ember-500 cursor-pointer transition motion-reduce:transition-none"
        >
          لغو
        </button>
        <button
          type="submit"
          disabled={pending || form.formState.isSubmitting}
          className="px-4 py-2 text-sm rounded-xl bg-ember-500 text-white hover:bg-ember-600 cursor-pointer transition motion-reduce:transition-none disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {pending || form.formState.isSubmitting
            ? "لطفا صبر کنید..."
            : campaign
              ? "ذخیره تغییرات"
              : "ساخت کمپین"}
        </button>
      </div>
    </form>
  );
}
