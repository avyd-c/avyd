"use client";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  updateInventoryItemSchema,
  UpdateInventoryItemInput,
  UpdateInventoryItemValues,
  unitShortLabel,
} from "../schemas";
import { InputField } from "@/components/forms/fields/InputField";
import { NumericField } from "@/components/forms/fields/NumericField";
import { CheckBoxField } from "@/components/forms/fields/CheckBoxField";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  getInventoryItem,
  updateInventoryItem,
} from "@/store/inventory/action";
import type { InventoryItemType } from "@/store/inventory/inventorySlice";
import { applyFieldErrors, getApiMessage } from "@/libs/api-errors";
import {
  baseUnitLabel,
  classifyStockSubmitFailure,
  fromBaseQuantity,
  naturalUnitForBase,
} from "../stock";

interface UpdateInventoryItemFormProps {
  item: InventoryItemType;
  onClose: () => void;
  onSuccess?: (summary: {
    kind: "in" | "out" | "adjust" | "update" | "proposal";
    qty?: number;
    unit?: string;
  }) => void;
  onRefetchFailed?: () => void;
}

export function UpdateInventoryItemForm({
  item,
  onClose,
  onSuccess,
  onRefetchFailed,
}: UpdateInventoryItemFormProps) {
  const dispatch = useAppDispatch();
  const pending = useAppSelector((state) => state.inventory.pending);
  const naturalUnit = naturalUnitForBase(item.baseUnit);
  const [unknown, setUnknown] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const form = useForm<UpdateInventoryItemInput, unknown, UpdateInventoryItemValues>(
    {
      resolver: zodResolver(updateInventoryItemSchema),
      defaultValues: {
        itemId: item._id,
        name: item.name,
        minStock: fromBaseQuantity(item.minStock, item.baseUnit),
        minStockUnit: naturalUnit,
        description: item.description,
        isActive: item.isActive,
        allowNegative: item.allowNegative,
      },
      mode: "onChange",
    },
  );

  const onSubmit = async (data: UpdateInventoryItemValues) => {
    if (unknown) return;
    setSubmitError(null);
    try {
      await dispatch(
        updateInventoryItem({ ...data, itemId: item._id }),
      ).unwrap();
    } catch (err) {
      if (classifyStockSubmitFailure(err) === "unknown") {
        setUnknown(true);
        return;
      }
      applyFieldErrors(err, form);
      setSubmitError(getApiMessage(err));
      return;
    }
    try {
      await dispatch(getInventoryItem(item._id)).unwrap();
    } catch {
      if (onRefetchFailed) onRefetchFailed();
      else onClose();
      return;
    }
    if (onSuccess) onSuccess({ kind: "update" });
    else onClose();
  };

  return (
    <form onSubmit={form.handleSubmit(onSubmit)}>
      <div className="p-4 space-y-4">
        <InputField
          control={form.control}
          name="name"
          label="نام کالا"
          placeholder="مثلاً آرد، گوشت، پنیر..."
        />
        <NumericField
          control={form.control}
          name="minStock"
          label={`حد هشدار موجودی (${unitShortLabel(naturalUnit)})`}
          placeholder="مثلاً ۵"
        />
        <p className="text-xs text-stone-500 dark:text-stone-400">
          واحد پایه: {baseUnitLabel(item.baseUnit)} — در ویرایش قابل تغییر نیست
        </p>
        <InputField
          control={form.control}
          name="description"
          label="توضیحات"
          placeholder="توضیح اختیاری"
        />
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <CheckBoxField
            control={form.control}
            name="isActive"
            label="فعال"
          />
          <CheckBoxField
            control={form.control}
            name="allowNegative"
            label="اجازه موجودی منفی"
          />
        </div>
        <p className="text-xs text-stone-500 dark:text-stone-400">
          حد هشدار موجودی را با واحدی که خودتان می‌خرید ({unitShortLabel(naturalUnit)})
          وارد کنید؛ سرور آن را به واحد پایه‌ی {baseUnitLabel(item.baseUnit)}{" "}
          تبدیل می‌کند. واحد پایه تغییر نمی‌کند.
        </p>
      </div>
      {(unknown || submitError) && (
        <div className="px-4 pb-3 space-y-2">
          {submitError && (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              {submitError}
            </p>
          )}
          {unknown && (
            <div
              role="alert"
              className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-300"
            >
              <p>
وضعیت ثبت مشخص نیست؛ پس از بستن فرم، مشخصات کالا در بالای صفحه را بررسی کنید.
              </p>
              <button
                type="button"
                onClick={onClose}
                className="mt-1 inline-flex min-h-11 items-center font-medium underline underline-offset-4 cursor-pointer transition motion-reduce:transition-none"
              >
                بستن و بررسی مشخصات
              </button>
            </div>
          )}
        </div>
      )}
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
          disabled={pending || form.formState.isSubmitting || unknown}
          className="px-4 py-2 text-sm rounded-xl bg-ember-500 text-white hover:bg-ember-600 cursor-pointer transition motion-reduce:transition-none disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {pending || form.formState.isSubmitting ? "لطفا صبر کنید..." : "ذخیره تغییرات"}
        </button>
      </div>
    </form>
  );
}
