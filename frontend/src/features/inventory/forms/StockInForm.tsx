"use client";
import { useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  stockInSchema,
  StockInInput,
  StockInValues,
  unitShortLabel,
} from "../schemas";
import { InputField } from "@/components/forms/fields/InputField";
import { PriceField } from "@/components/forms/fields/PriceField";
import { NumericField } from "@/components/forms/fields/NumericField";
import { JalaliDateField } from "@/components/forms/fields/JalaliDateField";
import { SelectInput } from "@/components/forms/fields/SelectField";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { getInventoryItem, stockIn } from "@/store/inventory/action";
import type { InventoryItemType } from "@/store/inventory/inventorySlice";
import { applyFieldErrors, getApiMessage } from "@/libs/api-errors";
import {
  classifyStockSubmitFailure,
  formatBaseQuantity,
  isStaleStockSnapshot,
  naturalUnitForBase,
  previewBaseQuantity,
  unitOptionsForBase,
} from "../stock";

interface StockInFormProps {
  item: InventoryItemType;
  onClose: () => void;
  onSuccess?: (summary: {
    kind: "in" | "out" | "adjust" | "update" | "proposal";
    qty?: number;
    unit?: string;
  }) => void;
  onRefetchFailed?: () => void;
  onCheckLedger?: () => void;
}

export function StockInForm({
  item,
  onClose,
  onSuccess,
  onRefetchFailed,
  onCheckLedger,
}: StockInFormProps) {
  const dispatch = useAppDispatch();
  const pending = useAppSelector((state) => state.inventory.pending);
  const unitOptions = unitOptionsForBase(item.baseUnit);
  const snapshotRef = useRef(item.currentStock);
  const [stale, setStale] = useState(false);
  const [unknown, setUnknown] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const form = useForm<StockInInput, unknown, StockInValues>({
    resolver: zodResolver(stockInSchema),
    defaultValues: {
      itemId: item._id,
      unit: naturalUnitForBase(item.baseUnit),
      batchNumber: "",
      receivedAt: "",
      expiryDate: "",
      notes: "",
    },
    mode: "onChange",
  });

  const qty = Number(form.watch("qty"));
  const unit = form.watch("unit") ?? naturalUnitForBase(item.baseUnit);
  const preview =
    Number.isFinite(qty) && qty > 0
      ? previewBaseQuantity(item.currentStock, qty, unit)
      : item.currentStock;

  /** Re-read before writing; a changed balance aborts this submit once. */
  const precheckFresh = async (): Promise<boolean> => {
    try {
      const fresh = await dispatch(getInventoryItem(item._id)).unwrap();
      const freshStock = (
        fresh as { data?: { item?: { currentStock?: unknown } } }
      )?.data?.item?.currentStock;
      if (typeof freshStock !== "number" || !Number.isFinite(freshStock)) {
        setSubmitError("تازه‌سازی موجودی انجام نشد؛ دوباره تلاش کنید.");
        return false;
      }
      const freshValue = freshStock;
      if (isStaleStockSnapshot(snapshotRef.current, freshValue)) {
        snapshotRef.current = freshValue;
        setStale(true);
        return false;
      }
      return true;
    } catch {
      setSubmitError("تازه‌سازی موجودی انجام نشد؛ دوباره تلاش کنید.");
      return false;
    }
  };

  const onSubmit = async (data: StockInValues) => {
    if (unknown) return;
    setSubmitError(null);
    if (!(await precheckFresh())) return;
    try {
      await dispatch(stockIn({ ...data, itemId: item._id })).unwrap();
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
    if (onSuccess) onSuccess({ kind: "in", qty: data.qty, unit: data.unit });
    else onClose();
  };

  return (
    <form onSubmit={form.handleSubmit(onSubmit)}>
      <div className="p-4 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <NumericField
            control={form.control}
            name="qty"
            label="مقدار"
            placeholder="مثلاً ۱۰"
          />
          <SelectInput
            control={form.control}
            name="unit"
            label="واحد"
            placeholder="انتخاب واحد"
            options={unitOptions.map((u) => ({ value: u.id, label: u.label }))}
          />
        </div>
        <PriceField
          control={form.control}
          name="unitPrice"
          label={`قیمت خرید هر ${unitShortLabel(unit)} (تومان)`}
        />
        <div className="rounded-xl border border-stone-200 dark:border-white/10 bg-ember-50 dark:bg-white/5 p-3 text-sm">
          <div className="flex items-center justify-between gap-3 text-stone-600 dark:text-stone-300">
            <span>موجودی فعلی</span>
            <span>{formatBaseQuantity(item.currentStock, item.baseUnit)}</span>
          </div>
          <div className="mt-1 flex items-center justify-between gap-3 font-semibold text-ember-700 dark:text-ember-200">
            <span>موجودی پس از ثبت</span>
            <span>{formatBaseQuantity(preview, item.baseUnit)}</span>
          </div>
        </div>
        <InputField
          control={form.control}
          name="batchNumber"
          label="شماره سری (اختیاری)"
          placeholder="مثلاً LOT-1403-01"
        />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <JalaliDateField
            control={form.control}
            name="receivedAt"
            label="تاریخ ورود (اختیاری)"
            placeholder="انتخاب تاریخ ورود"
          />
          <JalaliDateField
            control={form.control}
            name="expiryDate"
            label="تاریخ انقضا (اختیاری)"
            placeholder="انتخاب تاریخ انقضا"
          />
        </div>
        <InputField
          control={form.control}
          name="notes"
          label="یادداشت"
          placeholder="یادداشت اختیاری"
        />
        <p className="text-xs text-stone-500 dark:text-stone-400">
          مصرف همیشه از قدیمی‌ترین سری (بر اساس تاریخ واقعی ورود) انجام
          می‌شود؛ تاریخ انقضا ترتیب مصرف را تغییر نمی‌دهد.
        </p>
      </div>
      {(stale || unknown || submitError) && (
        <div className="px-4 pb-3 space-y-2">
          {stale && (
            <div
              role="alert"
              className="rounded-xl border border-amber-500/30 dark:border-amber-400/30 bg-amber-100 dark:bg-amber-500/15 px-3 py-2 text-sm text-amber-800 dark:text-amber-300"
            >
              موجودی از زمان بازکردن فرم تغییر کرده است. مقدار جدید را بررسی کنید.
            </div>
          )}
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
                وضعیت ثبت مشخص نیست؛ پیش از هر ثبت دوباره گردش کالا را بررسی کنید.
              </p>
              <button
                type="button"
                onClick={() => onCheckLedger?.()}
                className="mt-1 inline-flex min-h-11 items-center font-medium underline underline-offset-4 cursor-pointer transition motion-reduce:transition-none"
              >
                مشاهده گردش کالا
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
          {pending || form.formState.isSubmitting ? "لطفا صبر کنید..." : "ثبت ورود"}
        </button>
      </div>
    </form>
  );
}
