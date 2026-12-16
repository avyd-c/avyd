"use client";

import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { CalendarClock, Gift, Percent } from "lucide-react";
import { Button } from "@/components/Button";
import { CheckBoxField } from "@/components/forms/fields/CheckBoxField";
import { InputField } from "@/components/forms/fields/InputField";
import { NumericField } from "@/components/forms/fields/NumericField";
import { PriceField } from "@/components/forms/fields/PriceField";
import { redemptionState } from "@/features/loyalty/points";
import {
  buildLoyaltyPayload,
  loyaltySettingsDefaults,
  loyaltySettingsSchema,
  type LoyaltySettingsInput,
  type LoyaltySettingsValues,
} from "@/features/loyalty/settings";
import { applyFieldErrors, getApiMessage } from "@/libs/api-errors";
import { formatPrice } from "@/libs/price";
import { notifyError } from "@/libs/toast";
import { getUser, updateLoyaltyInfo } from "@/store/user/action";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

/**
 * The owner's loyalty config (#324): on/off, earn rate, point value and expiry.
 *
 * Saves through `POST /user/update` like the profile forms, with its own thunk
 * so its pending state never collides with the business form's. Every numeric
 * box is "blank = leave unchanged" (`buildLoyaltyPayload` omits it), so saving
 * the switch alone never clears a stored rate.
 */
export function LoyaltyForm() {
  const { user, pending } = useAppSelector((state) => state.user);
  const dispatch = useAppDispatch();
  const [success, setSuccess] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const form = useForm<LoyaltySettingsInput, unknown, LoyaltySettingsValues>({
    resolver: zodResolver(loyaltySettingsSchema),
    defaultValues: loyaltySettingsDefaults(user),
    mode: "onChange",
  });

  useEffect(() => {
    if (user) form.reset(loyaltySettingsDefaults(user));
  }, [user, form]);

  // The live disabled-state hint: a real read of the controls the owner is
  // editing, never a decorative message. An explicit 0 is passed through on
  // purpose: it is the value that makes redemption ineligible, and mapping it
  // to `undefined` would hide that branch. Only a blank box is unknown.
  const enabled = form.watch("loyaltyEnabled");
  const redemptionValueInput = form.watch("loyaltyRedemptionValue");
  const redemptionValue =
    typeof redemptionValueInput === "number" ? redemptionValueInput : undefined;
  const redemption = redemptionState({ enabled, redemptionValue });

  const onSubmit = async (values: LoyaltySettingsValues) => {
    try {
      const res = await dispatch(
        updateLoyaltyInfo(buildLoyaltyPayload(values)),
      ).unwrap();
      setError(null);
      setSuccess(res.message);
      // The endpoint answers with `{ otpSent }` and no user, so the store
      // keeps the pre-save copy until it is refetched. The save already
      // succeeded, so a failed refetch is reported without undoing it.
      dispatch(getUser())
        .unwrap()
        .catch(() =>
          setError(
            "تنظیمات ذخیره شد، اما دریافت دوباره اطلاعات انجام نشد؛ صفحه را دوباره بارگذاری کنید.",
          ),
        );
    } catch (err) {
      setSuccess(null);
      setError(getApiMessage(err));
      applyFieldErrors(err, form);
      notifyError(err);
    }
  };

  const isBusy = pending || form.formState.isSubmitting;

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5">
      <CheckBoxField
        control={form.control}
        name="loyaltyEnabled"
        label="باشگاه مشتریان فعال باشد"
      />
      <p className="-mt-3 text-xs text-stone-500 dark:text-stone-400">
        با خاموش بودن باشگاه، امتیاز جدیدی ثبت نمی‌شود و امتیازهای قبلی خرج
        نمی‌شوند تا دوباره روشن شود.
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <InputField
          control={form.control}
          name="loyaltyEarnRate"
          label="نرخ کسب امتیاز (درصد)"
          placeholder="مثلاً ۱"
          inputMode="decimal"
          dir="ltr"
          Icon={Percent}
        />
        <PriceField
          control={form.control}
          name="loyaltyRedemptionValue"
          label="ارزش هر امتیاز (تومان)"
          placeholder="مثلاً ۱"
          Icon={Gift}
        />
        <NumericField
          control={form.control}
          name="loyaltyExpiryDays"
          label="اعتبار امتیاز (روز)"
          placeholder="۰ = بدون انقضا"
          Icon={CalendarClock}
        />
      </div>

      <ul className="space-y-1 text-xs text-stone-500 dark:text-stone-400">
        <li>
          نرخ بر اساس مبلغ سفارش است: با نرخ ۱٪ از هر ۱۰۰٬۰۰۰ تومان خرید،
          ۱٬۰۰۰ امتیاز ثبت می‌شود.
        </li>
        <li>
          ارزش هر امتیاز تعیین می‌کند موقع خرج کردن، هر امتیاز چند تومان تخفیف
          باشد.
        </li>
        <li>مدت اعتبار ۰ یعنی امتیازها هیچ‌وقت منقضی نمی‌شوند.</li>
      </ul>

      <div
        role="status"
        className={`rounded-xl border px-3 py-2 text-xs ${
          redemption.canRedeem
            ? "border-green-500/30 bg-green-500/10 text-green-700 dark:border-green-400/30 dark:bg-green-500/15 dark:text-green-300"
            : "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:border-amber-400/30 dark:bg-amber-500/15 dark:text-amber-300"
        }`}
      >
        {redemption.canRedeem
          ? redemptionValue !== undefined
            ? `هر امتیاز ${formatPrice(redemptionValue)} ارزش دارد و در سفارش‌های پنل کارکنان قابل خرج است.`
            : "با تعیین ارزش هر امتیاز، مشتریان می‌توانند امتیاز را در سفارش‌های پنل کارکنان خرج کنند."
          : redemption.reason}
      </div>

      <div className="flex flex-wrap gap-3 pt-2">
        <Button type="submit" disabled={isBusy}>
          {isBusy ? "لطفا صبر کنید..." : "ذخیره تنظیمات باشگاه"}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={isBusy}
          onClick={() => form.reset(loyaltySettingsDefaults(user))}
        >
          لغو
        </Button>
      </div>

      {success && (
        <p className="text-green-600 dark:text-green-400 text-sm">{success}</p>
      )}
      {error && <p className="text-red-600 dark:text-red-400 text-sm">{error}</p>}
    </form>
  );
}
