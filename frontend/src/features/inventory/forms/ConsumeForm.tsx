"use client";
import { useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  consumeSchema,
  ConsumeInput,
  ConsumeValues,
  CONSUME_TYPE_OPTIONS,
  unitShortLabel,
} from "../schemas";
import { InputField } from "@/components/forms/fields/InputField";
import { NumericField } from "@/components/forms/fields/NumericField";
import { SelectInput } from "@/components/forms/fields/SelectField";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { consumeStock, getInventoryItem } from "@/store/inventory/action";
import type { InventoryItemType } from "@/store/inventory/inventorySlice";
import { applyFieldErrors, getApiMessage } from "@/libs/api-errors";
import { formatNumber } from "@/libs/price";
import {
  classifyStockSubmitFailure,
  formatBaseQuantity,
  isStaleStockSnapshot,
  naturalUnitForBase,
  previewBaseQuantity,
  unitOptionsForBase,
} from "../stock";

interface ConsumeFormProps {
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

export function ConsumeForm({
  item,
  onClose,
  onSuccess,
  onRefetchFailed,
  onCheckLedger,
}: ConsumeFormProps) {
  const dispatch = useAppDispatch();
  const pending = useAppSelector((state) => state.inventory.pending);
  const unitOptions = unitOptionsForBase(item.baseUnit);
  const snapshotRef = useRef(item.currentStock);
  const [stale, setStale] = useState(false);
  const [unknown, setUnknown] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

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

  const onSubmit = async (data: ConsumeValues) => {
    if (unknown) return;
    setSubmitError(null);
    if (short) {
      form.setError("qty", { message: "موجودی کافی نیست" });
      return;
    }
    if (!(await precheckFresh())) return;
    try {
      await dispatch(consumeStock({ ...data, itemId: item._id })).unwrap();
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
    if (onSuccess) onSuccess({ kind: "out", qty: data.qty, unit: data.unit });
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
          <p
            className={
              short
                ? "font-semibold text-red-600 dark:text-red-400"
                : "font-semibold text-ember-700 dark:text-ember-200"
            }
          >
            {`خروج: ${formatNumber(qty)} ${unitShortLabel(unit)} · موجودی فعلی: ${formatBaseQuantity(
              item.currentStock,
              item.baseUnit,
            )} · موجودی پس از ثبت (برآورد): ${formatBaseQuantity(
              preview,
              item.baseUnit,
            )}`}
          </p>
          {short && (
            <p className="mt-2 text-xs text-red-600 dark:text-red-400">
              بیش از موجودی فعلی است. مقدار را کم کنید یا برای این کالا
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
          مصرف از قدیمی‌ترین سری انجام و برای هر سری تراکنش جداگانه با
          قیمت همان سری ثبت می‌شود.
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
          {pending || form.formState.isSubmitting ? "لطفا صبر کنید..." : "ثبت خروج"}
        </button>
      </div>
    </form>
  );
}
