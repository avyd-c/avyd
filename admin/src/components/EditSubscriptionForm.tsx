import { useState } from "react";
import { Controller, useForm, type Control } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "react-toastify";
import { DatePicker } from "zaman";
import { Clock, CreditCard, Tag, Wallet } from "lucide-react";
import { Button } from "@/components/Button";
import { InputField } from "@/components/forms/fields/InputField";
import { SelectInput } from "@/components/forms/fields/SelectField";
import {
  SUBSCRIPTION_DURATION_OPTIONS,
  createUpdateSubscriptionSchema,
  subscriptionDurationOptions,
  type AdminSubscription,
  type UpdateSubscriptionInput,
  type UpdateSubscriptionValues,
} from "@/schemas/subscription";
import {
  subscriptionToFormValues,
  toDate,
  toNoonISO,
} from "@/libs/subscription-form";
import { subscriptionStatusLabel } from "@/libs/page-state";
import { formatNumber, formatPrice } from "@/libs/format";
import { usePlansStore } from "@/stores/plans-store";
import { useSubscriptionsStore } from "@/stores/subscriptions-store";

const STATUS_OPTIONS = (["pending", "completed", "failed"] as const).map(
  (value) => ({ value, label: subscriptionStatusLabel(value) }),
);

const CATALOGUE_DURATIONS = new Set<number>(SUBSCRIPTION_DURATION_OPTIONS);

interface EditSubscriptionFormProps {
  row: AdminSubscription;
  onClose: () => void;
}

/**
 * Edit form for the fields `AdminUpdateSubscriptionDto` accepts. `id` is shown
 * read-only (it is the row identity, not a field to type), and every optional
 * field left untouched is dropped from the request body by the store.
 */
export function EditSubscriptionForm({
  row,
  onClose,
}: EditSubscriptionFormProps) {
  const plans = usePlansStore((state) => state.plans);
  const { updateSubscription, pending } = useSubscriptionsStore();
  const [locale, setLocale] = useState<"fa" | "en">("fa");

  const durations = subscriptionDurationOptions(row.durationInMonths);
  const durationOptions = durations.map((months) => ({
    value: String(months),
    label: CATALOGUE_DURATIONS.has(months)
      ? `${formatNumber(months)} ماهه`
      : `${formatNumber(months)} ماهه (دوره قدیمی)`,
  }));

  const planOptions = plans.map((plan) => ({
    value: plan.id,
    label: plan.isActive ? plan.name : `${plan.name} (غیرفعال)`,
  }));
  if (
    row.plan?.id &&
    !planOptions.some((option) => option.value === row.plan?.id)
  ) {
    planOptions.unshift({
      value: row.plan.id,
      label: row.plan.name ?? "پلن فعلی",
    });
  }

  const form = useForm<UpdateSubscriptionInput, unknown, UpdateSubscriptionValues>(
    {
      resolver: zodResolver(createUpdateSubscriptionSchema(durations)),
      defaultValues: subscriptionToFormValues(row),
      mode: "onChange",
    },
  );

  const selectedPlanId = String(form.watch("planId") ?? "");
  const selectedPlan =
    plans.find((plan) => plan.id === selectedPlanId) ??
    (row.plan?.id === selectedPlanId ? row.plan : undefined);

  const submitting = pending || form.formState.isSubmitting;

  const onSubmit = async (values: UpdateSubscriptionValues) => {
    const message = await updateSubscription(values);
    if (message) {
      toast.success(message);
      onClose();
    } else {
      toast.error(
        useSubscriptionsStore.getState().error ?? "به‌روزرسانی اشتراک ناموفق بود.",
      );
    }
  };

  return (
    <form
      onSubmit={form.handleSubmit(onSubmit)}
      className="space-y-4 p-4 sm:p-5"
      noValidate
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-stone-200 dark:border-white/10 bg-stone-100 dark:bg-night-800 p-3 text-xs text-stone-600 dark:text-stone-300">
        <span>
          شناسه اشتراک:{" "}
          <span
            dir="ltr"
            className="font-medium text-stone-800 dark:text-stone-100"
          >
            {row.id}
          </span>
        </span>
        <span>کاربر: {row.user?.name ?? "—"}</span>
        <span>وضعیت فعلی: {subscriptionStatusLabel(row.status)}</span>
        <span className="text-stone-500 dark:text-stone-400">
          شناسه قابل ویرایش نیست
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <SelectInput
          control={form.control}
          name="status"
          label="وضعیت"
          placeholder="بدون تغییر"
          options={STATUS_OPTIONS}
          Icon={Tag}
        />
        <SelectInput
          control={form.control}
          name="planId"
          label="پلن"
          placeholder="بدون تغییر"
          options={planOptions}
          Icon={CreditCard}
        />
        <SelectInput
          control={form.control}
          name="durationInMonths"
          label="مدت (ماه)"
          placeholder="بدون تغییر"
          options={durationOptions}
          Icon={Clock}
        />
        <InputField
          control={form.control}
          name="pricePaid"
          type="number"
          dir="ltr"
          inputMode="numeric"
          label="مبلغ پرداختی (تومان)"
          placeholder="0"
          Icon={Wallet}
        />
      </div>

      {selectedPlan?.price != null && (
        <p className="-mt-2 text-xs text-stone-500 dark:text-stone-400">
          قیمت ماهانه این پلن: {formatPrice(selectedPlan.price)}
        </p>
      )}

      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium text-stone-700 dark:text-stone-300">
          بازه اشتراک
        </span>
        <button
          type="button"
          onClick={() => setLocale((value) => (value === "fa" ? "en" : "fa"))}
          className="text-xs px-2 py-1 rounded-xl border border-stone-200 dark:border-white/10 text-stone-600 dark:text-stone-300 hover:border-ember-500 transition-colors motion-reduce:transition-none"
        >
          {locale === "fa" ? "شمسی" : "میلادی"}
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <SubscriptionDateField
          control={form.control}
          name="startDate"
          id="subscription-start-date"
          label="تاریخ شروع"
          locale={locale}
        />
        <SubscriptionDateField
          control={form.control}
          name="endDate"
          id="subscription-end-date"
          label="تاریخ پایان"
          locale={locale}
        />
      </div>

      <div className="flex flex-wrap gap-3 pt-4">
        <Button type="submit" disabled={submitting}>
          {submitting ? "در حال ذخیره..." : "ذخیره تغییرات"}
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={onClose}
          disabled={submitting}
        >
          لغو
        </Button>
      </div>
    </form>
  );
}

interface SubscriptionDateFieldProps {
  // Must spell out all three generics: Control's third one defaults to
  // TFieldValues, but `form.control` carries the resolver's output type
  // (TTransformedValues), and the two are not assignable to each other.
  control: Control<
    UpdateSubscriptionInput,
    unknown,
    UpdateSubscriptionValues
  >;
  name: "startDate" | "endDate";
  id: string;
  label: string;
  locale: "fa" | "en";
}

/** Shamsi/Gregorian DatePicker field with the shared label + error anatomy. */
function SubscriptionDateField({
  control,
  name,
  id,
  label,
  locale,
}: SubscriptionDateFieldProps) {
  return (
    <div className="space-y-1">
      <label
        htmlFor={id}
        className="text-sm font-medium text-stone-700 dark:text-stone-300"
      >
        {label}
      </label>
      <Controller
        control={control}
        name={name}
        render={({ field, fieldState }) => (
          <>
            <DatePicker
              key={`${field.value ? String(field.value) : "empty"}-${locale}`}
              locale={locale}
              direction={locale === "fa" ? "rtl" : "ltr"}
              round="x2"
              accentColor="#EA580C"
              defaultValue={toDate(field.value)}
              onChange={(event) => field.onChange(toNoonISO(event.value))}
              inputClass="w-full py-2 px-3 rounded-xl border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-900 dark:text-stone-100 transition motion-reduce:transition-none focus:outline-none focus:ring-2 focus:ring-ember-500"
              inputAttributes={{
                id,
                placeholder: "انتخاب تاریخ",
                "aria-label": label,
              }}
            />
            {fieldState.error && (
              <p className="text-red-500 dark:text-red-400 text-sm">{fieldState.error.message}</p>
            )}
          </>
        )}
      />
    </div>
  );
}

export default EditSubscriptionForm;
