"use client";

import { useEffect, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ChevronDown } from "lucide-react";
import {
  createInventoryItemSchema,
  CreateInventoryItemInput,
  CreateInventoryItemValues,
  INVENTORY_UNIT_OPTIONS,
  unitShortLabel,
} from "../schemas";
import { classifyStockSubmitFailure } from "../stock";
import { InputField } from "@/components/forms/fields/InputField";
import { SelectInput } from "@/components/forms/fields/SelectField";
import { CheckBoxField } from "@/components/forms/fields/CheckBoxField";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { createInventoryItem } from "@/store/inventory/action";
import { notifySuccess } from "@/libs/toast";
import {
  applyFieldErrors,
  getApiMessage,
  isPlanLimitError,
} from "@/libs/api-errors";

export function InventoryItemForm({
  onClose,
  onCreated,
  onDirtyChange,
  onUnknownChange,
}: {
  onClose: () => void;
  onCreated: (id: string) => void;
  onDirtyChange?: (dirty: boolean) => void;
  onUnknownChange?: (unknown: boolean) => void;
}) {
  const dispatch = useAppDispatch();
  const pending = useAppSelector((state) => state.inventory.pending);
  const [showMore, setShowMore] = useState(false);
  const [submitUnknown, setSubmitUnknown] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const form = useForm<CreateInventoryItemInput, unknown, CreateInventoryItemValues>({
    resolver: zodResolver(createInventoryItemSchema),
    defaultValues: {
      name: "",
      unit: undefined,
      minStock: "",
      description: "",
      allowNegative: false,
    },
    mode: "onChange",
  });

  const watchedUnit = useWatch({ control: form.control, name: "unit" });

  useEffect(() => {
    const subscription = form.watch(() => {
      onDirtyChange?.(form.formState.isDirty);
    });
    return () => subscription.unsubscribe();
  }, [form, onDirtyChange]);

  const onSubmit = async (data: CreateInventoryItemValues) => {
    setSubmitError(null);
    const body: Partial<CreateInventoryItemValues> = {
      name: data.name,
      unit: data.unit,
      allowNegative: data.allowNegative,
    };
    if (data.minStock !== undefined) body.minStock = data.minStock;
    if (data.description?.trim()) body.description = data.description;

    try {
      const res = await dispatch(
        createInventoryItem(body as CreateInventoryItemValues),
      ).unwrap();
      notifySuccess(res.message, "کالا ایجاد شد");
      form.reset();
      onCreated(res.data?._id);
    } catch (err) {
      if (classifyStockSubmitFailure(err) === "unknown") {
        setSubmitUnknown(true);
        onUnknownChange?.(true);
        setSubmitError(null);
        return;
      }
      applyFieldErrors(err, form);
      setSubmitError(
        isPlanLimitError(err)
          ? "به سقف کالاهای انبار در پلن فعلی رسیده‌اید"
          : getApiMessage(err),
      );
    }
  };

  const isSubmitting = form.formState.isSubmitting;
  const minStockLabel = watchedUnit
    ? `حد هشدار موجودی (${unitShortLabel(watchedUnit)})`
    : "حد هشدار موجودی";

  return (
    <form onSubmit={form.handleSubmit(onSubmit)}>
      <div className="space-y-4">
        <InputField
          control={form.control}
          name="name"
          label="نام کالا"
          placeholder="مثلاً آرد سفید"
          requirement="required"
        />
        <SelectInput
          control={form.control}
          name="unit"
          label="واحد اندازه‌گیری"
          placeholder="واحد را انتخاب کنید"
          requirement="required"
          options={INVENTORY_UNIT_OPTIONS.map((u) => ({
            value: u.id,
            label: u.label,
          }))}
        />
        <div className="space-y-1">
          <InputField
            control={form.control}
            name="minStock"
            label={minStockLabel}
            placeholder="مثلاً ۵"
          />
          <p className="text-xs text-stone-500 dark:text-stone-400">
            برای پیگیری کمبود، حد موجودی این کالا را مشخص کنید.
          </p>
        </div>

        <button
          type="button"
          aria-expanded={showMore}
          onClick={() => setShowMore((v) => !v)}
          className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-ember-700 dark:text-ember-200 transition motion-reduce:transition-none cursor-pointer"
        >
          تنظیمات بیشتر
          <ChevronDown
            size={16}
            aria-hidden="true"
            className={`transition motion-reduce:transition-none ${showMore ? "rotate-180" : ""}`}
          />
        </button>

        {showMore && (
          <div className="space-y-4">
            <InputField
              control={form.control}
              name="description"
              label="توضیحات"
              placeholder="توضیح اختیاری"
              requirement="optional"
            />
            <div className="space-y-1">
              <CheckBoxField
                control={form.control}
                name="allowNegative"
                label="اجازهٔ موجودی منفی"
              />
              <p className="text-xs text-stone-500 dark:text-stone-400">
                با فعال‌کردن این گزینه، موجودی کالا می‌تواند کمتر از صفر شود.
              </p>
            </div>
          </div>
        )}

        {submitUnknown && (
          <div
            role="alert"
            className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:border-amber-400/30 dark:bg-amber-500/15 dark:text-amber-300"
          >
            وضعیت ثبت مشخص نیست؛ پیش از هر ثبت دوباره فهرست کالاها را بررسی کنید.
          </div>
        )}
        {submitError && (
          <div
            role="alert"
            className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-600 dark:text-red-400"
          >
            {submitError}
          </div>
        )}
      </div>

      <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-stone-200 dark:border-white/10 pt-4">
        <button
          type="button"
          onClick={onClose}
          className="inline-flex min-h-11 items-center px-4 py-2 text-sm rounded-xl bg-white dark:bg-night-800 border border-stone-300 dark:border-white/10 text-stone-700 dark:text-stone-200 hover:border-ember-500 cursor-pointer transition motion-reduce:transition-none"
        >
          انصراف
        </button>
        {submitUnknown ? (
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-11 items-center px-4 py-2 text-sm rounded-xl bg-ember-500 text-white hover:bg-ember-600 cursor-pointer transition motion-reduce:transition-none"
          >
            بستن
          </button>
        ) : (
          <button
            type="submit"
            disabled={pending || isSubmitting || submitUnknown}
            className="inline-flex min-h-11 items-center px-4 py-2 text-sm rounded-xl bg-ember-500 text-white hover:bg-ember-600 cursor-pointer transition motion-reduce:transition-none disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {pending || isSubmitting ? "لطفا صبر کنید..." : "ایجاد کالا"}
          </button>
        )}
      </div>
    </form>
  );
}
