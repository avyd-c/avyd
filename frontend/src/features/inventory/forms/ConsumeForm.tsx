"use client";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  consumeSchema,
  ConsumeInput,
  ConsumeValues,
  CONSUME_TYPE_OPTIONS,
} from "../schemas";
import { InputField } from "@/components/forms/fields/InputField";
import { NumericField } from "@/components/forms/fields/NumericField";
import { SelectInput } from "@/components/forms/fields/SelectField";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { consumeStock, getInventoryItem } from "@/store/inventory/action";
import type { InventoryItemType } from "@/store/inventory/inventorySlice";
import { notifySuccess, notifyError } from "@/libs/toast";
import { applyFieldErrors } from "@/libs/api-errors";
import {
  formatBaseQuantity,
  naturalUnitForBase,
  previewBaseQuantity,
  unitOptionsForBase,
} from "../stock";

export function ConsumeForm({
  item,
  onClose,
}: {
  item: InventoryItemType;
  onClose: () => void;
}) {
  const dispatch = useAppDispatch();
  const pending = useAppSelector((state) => state.inventory.pending);
  const unitOptions = unitOptionsForBase(item.baseUnit);

  const form = useForm<ConsumeInput, unknown, ConsumeValues>({
    resolver: zodResolver(consumeSchema),
    defaultValues: {
      itemId: item._id,
      unit: naturalUnitForBase(item.baseUnit),
      type: "STOCK_OUT",
      notes: "",
    },
    mode: "onChange",
  });

  const qty = Number(form.watch("qty"));
  const unit = form.watch("unit") ?? naturalUnitForBase(item.baseUnit);
  const preview =
    Number.isFinite(qty) && qty > 0
      ? previewBaseQuantity(item.currentStock, -qty, unit)
      : item.currentStock;
  const short = preview < -1e-9 && !item.allowNegative;

  const onSubmit = async (data: ConsumeValues) => {
    if (short) {
      form.setError("qty", { message: "موجودی کافی نیست" });
      return;
    }
    try {
      const res = await dispatch(consumeStock({ ...data, itemId: item._id })).unwrap();
      notifySuccess(res.message, "خروج کالا ثبت شد");
      dispatch(getInventoryItem(item._id));
      onClose();
    } catch (err) {
      applyFieldErrors(err, form);
      notifyError(err);
    }
  };

  return (
    <form onSubmit={form.handleSubmit(onSubmit)}>
      <div className="p-4 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <NumericField
            control={form.control}
            name="qty"
            label="مقدار"
            placeholder="مثلاً ۲"
          />
          <SelectInput
            control={form.control}
            name="unit"
            label="واحد"
            placeholder="انتخاب واحد"
            options={unitOptions.map((u) => ({ value: u.id, label: u.label }))}
          />
        </div>
        <div className="rounded-xl border border-stone-200 dark:border-white/10 bg-ember-50 dark:bg-white/5 p-3 text-sm">
          <div className="flex items-center justify-between gap-3 text-stone-600 dark:text-stone-300">
            <span>موجودی فعلی</span>
            <span>{formatBaseQuantity(item.currentStock, item.baseUnit)}</span>
          </div>
          <div
            className={`mt-1 flex items-center justify-between gap-3 font-semibold ${
              short
                ? "text-red-600 dark:text-red-400"
                : "text-ember-700 dark:text-ember-200"
            }`}
          >
            <span>پس از ثبت</span>
            <span>{formatBaseQuantity(preview, item.baseUnit)}</span>
          </div>
          {short && (
            <p className="mt-2 text-xs text-red-600 dark:text-red-400">
              بیش از موجودی فعلی است. مقدار را کم کنید یا برای این آیتم
              موجودی منفی را فعال کنید.
            </p>
          )}
        </div>
        <SelectInput
          control={form.control}
          name="type"
          label="نوع خروج"
          placeholder="انتخاب نوع"
          options={CONSUME_TYPE_OPTIONS.map((t) => ({
            value: t.id,
            label: t.label,
          }))}
        />
        <InputField
          control={form.control}
          name="notes"
          label="یادداشت"
          placeholder="دلیل خروج (اختیاری)"
        />
        <p className="text-xs text-stone-500 dark:text-stone-400">
          مصرف از قدیمی‌ترین بچ انجام و برای هر بچ تراکنش جداگانه با
          قیمت همان بچ ثبت می‌شود.
        </p>
      </div>
      <div className="flex justify-end gap-2 border-t border-stone-200 dark:border-white/10 p-4">
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-2 text-sm rounded-xl bg-white dark:bg-night-800 border border-stone-300 dark:border-white/10 text-stone-700 dark:text-stone-200 hover:border-ember-500 cursor-pointer transition"
        >
          لغو
        </button>
        <button
          type="submit"
          disabled={pending || form.formState.isSubmitting}
          className="px-4 py-2 text-sm rounded-xl bg-ember-500 text-white hover:bg-ember-600 cursor-pointer transition motion-reduce:transition-none disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {pending || form.formState.isSubmitting ? "لطفا صبر کنید..." : "ثبت خروج"}
        </button>
      </div>
    </form>
  );
}
