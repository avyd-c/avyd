import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { toast } from "react-toastify";
import { DatePicker } from "zaman";
import { Button } from "@/components/Button";
import { InputField } from "@/components/forms/fields/InputField";
import { MultiSelectInput } from "@/components/forms/fields/MultiSelectInput";
import { SelectInput } from "@/components/forms/fields/SelectField";
import {
  fieldAria,
  fieldErrorId,
} from "@/components/forms/fields/field-a11y";
import {
  createCouponSchema,
  editCouponSchema,
  type Coupon,
  type CreateCouponInput,
  type CreateCouponValues,
} from "@/schemas/coupon";
import { useCouponsStore } from "@/stores/coupons-store";
import {
  PLAN_OPTIONS,
  buildCouponUpdatePayload,
  couponToFormValues,
} from "@/libs/coupon-form";
import { formatNumber } from "@/libs/format";

function toDate(value: unknown): Date | undefined {
  if (!value || typeof value !== "string") return undefined;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

function toNoonISO(day: Date): string {
  const atNoon = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 12);
  return atNoon.toISOString();
}

interface CreateCouponFormProps {
  onClose: () => void;
  /** Present = edit mode: prefill from the row and submit an update. */
  coupon?: Coupon;
}

/**
 * One coupon form for both modes: create (`POST /admin/discount/create`) and
 * edit (`POST /admin/discount/update`). In edit mode `usedCount` is shown
 * read-only and is never part of the submitted body, so an edit cannot reset
 * the usage counter.
 */
export function CreateCouponForm({ onClose, coupon }: CreateCouponFormProps) {
  const { createCoupon, updateCoupon, pending } = useCouponsStore();
  const [locale, setLocale] = useState<"fa" | "en">("fa");

  const form = useForm<CreateCouponInput, unknown, CreateCouponValues>({
    resolver: zodResolver(coupon ? editCouponSchema : createCouponSchema),
    defaultValues: coupon
      ? couponToFormValues(coupon)
      : {
          code: "",
          type: "percent",
          value: 0,
          applicablePlans: [],
          applicableToOrders: false,
          isActive: true,
        },
    mode: "onChange",
  });

  const expiresAt = form.watch("expiresAt");
  const submitting = pending || form.formState.isSubmitting;

  const onSubmit = async (data: CreateCouponValues) => {
    const message = coupon
      ? await updateCoupon(buildCouponUpdatePayload(coupon.id, data))
      : await createCoupon(data);
    if (message) {
      toast.success(message);
      onClose();
    } else {
      toast.error(
        useCouponsStore.getState().error ??
          (coupon
            ? "ویرایش کد تخفیف ناموفق بود."
            : "ایجاد کد تخفیف ناموفق بود."),
      );
    }
  };

  return (
    <form
      onSubmit={form.handleSubmit(onSubmit)}
      className="space-y-4 p-4 sm:p-5"
    >
      {coupon && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-stone-200 dark:border-white/10 bg-stone-100 dark:bg-night-800 p-3 text-xs text-stone-600 dark:text-stone-300">
          <span>
            استفاده‌شده: {formatNumber(coupon.usedCount)}
            {coupon.maxUses != null && (
              <> از {formatNumber(coupon.maxUses)}</>
            )}
          </span>
          <span className="text-stone-500 dark:text-stone-400">
            این شمارنده با ویرایش تغییر نمی‌کند
          </span>
        </div>
      )}

      <InputField
        control={form.control}
        name="code"
        label="کد تخفیف"
        placeholder="SUMMER20"
        requirement="required"
      />
      <SelectInput
        control={form.control}
        name="type"
        label="نوع تخفیف"
        options={[
          { value: "percent", label: "درصدی" },
          { value: "amount", label: "مبلغی" },
        ]}
      />
      <InputField
        control={form.control}
        name="value"
        type="number"
        label="مقدار"
        requirement="required"
      />
      <InputField
        control={form.control}
        name="maxUses"
        type="number"
        label="سقف استفاده (اختیاری)"
      />

      <MultiSelectInput
        control={form.control}
        name="applicablePlans"
        label="پلن‌های مشمول"
        placeholder="همه پلن‌ها"
        options={PLAN_OPTIONS}
      />
      <p className="-mt-3 text-xs text-stone-500 dark:text-stone-400">
        اگر هیچ پلنی انتخاب نشود، کد تخفیف برای همه پلن‌ها اعمال می‌شود.
      </p>

      <label className="flex items-center gap-2 text-sm text-stone-700 dark:text-stone-200 cursor-pointer">
        <input
          type="checkbox"
          className="h-4 w-4 rounded border-stone-300 dark:border-white/10 text-ember-500 focus:ring-ember-500"
          {...form.register("applicableToOrders")}
        />
        اعمال روی سفارش‌ها (نه اشتراک)
      </label>

      <div className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label
            htmlFor="coupon-expires-at"
            className="text-sm font-medium text-stone-700 dark:text-stone-300"
          >
            تاریخ انقضا (اختیاری)
          </label>
          <div className="flex items-center gap-2">
            {expiresAt ? (
              <button
                type="button"
                onClick={() =>
                  form.setValue("expiresAt", null, { shouldValidate: true })
                }
                className="text-xs px-2 py-1 rounded-lg border border-stone-200 dark:border-white/10 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-night-800 transition motion-reduce:transition-none"
              >
                پاک کردن
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => setLocale((v) => (v === "fa" ? "en" : "fa"))}
              className="text-xs px-2 py-1 rounded-lg border border-stone-200 dark:border-white/10 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-night-800 transition motion-reduce:transition-none"
            >
              {locale === "fa" ? "شمسی" : "میلادی"}
            </button>
          </div>
        </div>
        <Controller
          control={form.control}
          name="expiresAt"
          render={({ field, fieldState }) => (
            <>
              <DatePicker
                key={`${field.value ? String(field.value) : "empty"}-${locale}`}
                locale={locale}
                direction={locale === "fa" ? "rtl" : "ltr"}
                round="x2"
                accentColor="#EA580C"
                defaultValue={toDate(field.value)}
                onChange={(e) => field.onChange(toNoonISO(e.value))}
                inputClass="w-full py-2 px-3 rounded-xl border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-900 dark:text-stone-100 transition motion-reduce:transition-none focus:outline-none focus:ring-2 focus:ring-ember-500"
                inputAttributes={{
                  id: "coupon-expires-at",
                  placeholder: "انتخاب تاریخ",
                  "aria-label": "تاریخ انقضا",
                  ...fieldAria({
                    controlId: "coupon-expires-at",
                    hasError: Boolean(fieldState.error),
                  }),
                }}
              />
              {fieldState.error && (
                <p
                  id={fieldErrorId("coupon-expires-at")}
                  className="text-red-500 text-sm"
                >
                  {fieldState.error.message}
                </p>
              )}
            </>
          )}
        />
      </div>

      <Controller
        control={form.control}
        name="isActive"
        render={({ field }) => (
          <label className="flex items-center gap-3 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={Boolean(field.value)}
              onChange={(e) => field.onChange(e.target.checked)}
              className="w-5 h-5 rounded border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 accent-ember-500 cursor-pointer"
            />
            <span className="text-sm font-medium text-stone-700 dark:text-stone-300">
              فعال باشد
            </span>
          </label>
        )}
      />
      <div className="flex flex-wrap gap-3 pt-4">
        <Button type="submit" disabled={submitting}>
          {submitting
            ? "در حال ذخیره..."
            : coupon
              ? "ذخیره تغییرات"
              : "ایجاد"}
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

export default CreateCouponForm;
