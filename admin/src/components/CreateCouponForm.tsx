import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { toast } from "react-toastify";
import { Button } from "@/components/Button";
import { InputField } from "@/components/forms/fields/InputField";
import { SelectInput } from "@/components/forms/fields/SelectField";
import {
  createCouponSchema,
  type CreateCouponInput,
  type CreateCouponValues,
} from "@/schemas/coupon";
import { useCouponsStore } from "@/stores/coupons-store";
import { DatePicker } from "zaman";

function toDate(value: unknown): Date | undefined {
  if (!value || typeof value !== "string") return undefined;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

function toNoonISO(day: Date): string {
  const atNoon = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 12);
  return atNoon.toISOString();
}

export function CreateCouponForm({ onClose }: { onClose: () => void }) {
  const { createCoupon, pending } = useCouponsStore();
  const [locale, setLocale] = useState<"fa" | "en">("fa");

  const form = useForm<CreateCouponInput, unknown, CreateCouponValues>({
    resolver: zodResolver(createCouponSchema),
    defaultValues: {
      code: "",
      type: "percent",
      value: 0,
      applicablePlans: [],
      isActive: true,
    },
    mode: "onChange",
  });

  const submitting = pending || form.formState.isSubmitting;

  const onSubmit = async (data: CreateCouponValues) => {
    const message = await createCoupon(data);
    if (message) {
      toast.success(message);
      onClose();
    } else {
      toast.error(useCouponsStore.getState().error ?? "ایجاد کد تخفیف ناموفق بود.");
    }
  };

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4 p-4 sm:p-5">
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
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <label className="text-sm font-medium text-stone-700 dark:text-stone-300">تاریخ انقضا (اختیاری)</label>
          <button
            type="button"
            onClick={() => setLocale((v) => (v === "fa" ? "en" : "fa"))}
            className="text-xs px-2 py-1 rounded-lg border border-stone-200 dark:border-white/10 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-night-800 transition motion-reduce:transition-none"
          >
            {locale === "fa" ? "شمسی" : "میلادی"}
          </button>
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
                inputAttributes={{ placeholder: "انتخاب تاریخ" }}
              />
              {fieldState.error && (
                <p className="text-red-500 text-sm">{fieldState.error.message}</p>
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
            <span className="text-sm font-medium text-stone-700 dark:text-stone-300">فعال باشد</span>
          </label>
        )}
      />
      <div className="flex flex-wrap gap-3 pt-4">
        <Button type="submit" disabled={submitting}>
          {submitting ? "در حال ذخیره..." : "ایجاد"}
        </Button>
        <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
          لغو
        </Button>
      </div>
    </form>
  );
}

export default CreateCouponForm;
