"use client";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  adjustSchema,
  AdjustInput,
  AdjustValues,
  unitShortLabel,
} from "../schemas";
import { InputField } from "@/components/forms/fields/InputField";
import { NumericField } from "@/components/forms/fields/NumericField";
import { PriceField } from "@/components/forms/fields/PriceField";
import { SelectInput } from "@/components/forms/fields/SelectField";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { adjustStock, getInventoryItem } from "@/store/inventory/action";
import type { InventoryItemType } from "@/store/inventory/inventorySlice";
import { notifySuccess, notifyError } from "@/libs/toast";
import { applyFieldErrors } from "@/libs/api-errors";
import {
  formatBaseQuantity,
  naturalUnitForBase,
  previewBaseQuantity,
  unitOptionsForBase,
} from "../stock";

export function AdjustForm({
  item,
  onClose,
}: {
  item: InventoryItemType;
  onClose: () => void;
}) {
  const dispatch = useAppDispatch();
  const pending = useAppSelector((state) => state.inventory.pending);
  const unitOptions = unitOptionsForBase(item.baseUnit);

  const form = useForm<AdjustInput, unknown, AdjustValues>({
    resolver: zodResolver(adjustSchema),
    defaultValues: {
      itemId: item._id,
      unit: naturalUnitForBase(item.baseUnit),
      notes: "",
    },
    mode: "onChange",
  });

  const delta = Number(form.watch("delta"));
  const unit = form.watch("unit") ?? naturalUnitForBase(item.baseUnit);
  const hasDelta = Number.isFinite(delta) && delta !== 0;
  const preview = hasDelta
    ? previewBaseQuantity(item.currentStock, delta, unit)
    : item.currentStock;
  const short = hasDelta && preview < -1e-9 && !item.allowNegative;

  const onSubmit = async (data: AdjustValues) => {
    if (short) {
      form.setError("delta", { message: "موجودی کافی نیست" });
      return;
    }
    try {
      const res = await dispatch(adjustStock({ ...data, itemId: item._id })).unwrap();
      notifySuccess(res.message, "اصلاح موجودی ثبت شد");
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
            name="delta"
            label="اختلاف (مثبت/منفی)"
            placeholder="مثلاً ۲ یا ‎-۱٫۵"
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
            <span>موجودی جدید</span>
            <span>{formatBaseQuantity(preview, item.baseUnit)}</span>
          </div>
          {short && (
            <p className="mt-2 text-xs text-red-600 dark:text-red-400">
              این اصلاح موجودی را منفی می‌کند. مقدار را کم کنید یا برای این
              آیتم موجودی منفی را فعال کنید.
            </p>
          )}
        </div>
        <PriceField
          control={form.control}
          name="unitCost"
          label={`قیمت هر ${unitShortLabel(unit)} (فقط برای افزایش)`}
          requirement="optional"
        />
        <InputField
          control={form.control}
          name="notes"
          label="دلیل اصلاح"
          placeholder="مثلاً شمارش دوره‌ای یا ضایعات"
        />
        <p className="text-xs text-stone-500 dark:text-stone-400">
          عدد مثبت موجودی اضافه و عدد منفی از قدیمی‌ترین بچ کم می‌کند.
          هر اصلاح با دلیلش در تاریخچه ثبت می‌ماند.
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
          {pending || form.formState.isSubmitting ? "لطفا صبر کنید..." : "ثبت اصلاح"}
        </button>
      </div>
    </form>
  );
}
