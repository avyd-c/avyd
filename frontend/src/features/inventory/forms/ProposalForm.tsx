"use client";

import { useState } from "react";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  createProposalSchema,
  type CreateProposalInput,
  type CreateProposalValues,
  type ProposalKindValue,
} from "@/features/stock-proposal/schemas";
import { InputField } from "@/components/forms/fields/InputField";
import { NumericField } from "@/components/forms/fields/NumericField";
import { PriceField } from "@/components/forms/fields/PriceField";
import { SelectInput } from "@/components/forms/fields/SelectField";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { createProposal } from "@/store/stockProposal/action";
import type { InventoryItemType } from "@/store/inventory/inventorySlice";
import { applyFieldErrors, getApiMessage } from "@/libs/api-errors";
import {
  classifyStockSubmitFailure,
  naturalUnitForBase,
  unitOptionsForBase,
} from "../stock";
import { unitShortLabel } from "../schemas";

interface ProposalFormProps {
  item: InventoryItemType;
  kind: ProposalKindValue;
  onClose: () => void;
  onSuccess?: (summary: {
    kind: "in" | "out" | "adjust" | "update" | "proposal";
    qty?: number;
    unit?: string;
  }) => void;
}

export function ProposalForm({
  item,
  kind,
  onClose,
  onSuccess,
}: ProposalFormProps) {
  const dispatch = useAppDispatch();
  const pending = useAppSelector((state) => state.stockProposal.pending);
  const unitOptions = unitOptionsForBase(item.baseUnit);
  const [unknown, setUnknown] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const form = useForm<CreateProposalInput, unknown, CreateProposalValues>({
    resolver: zodResolver(createProposalSchema),
    mode: "onChange",
    defaultValues: {
      itemId: item._id,
      kind,
      qty: "" as unknown as number,
      unit: "",
      notes: "",
    },
  });

  const watchedUnit =
    form.watch("unit") || naturalUnitForBase(item.baseUnit);
  const adjustmentDirection = form.watch("adjustmentDirection");
  const directionError = form.formState.errors.adjustmentDirection;

  const directionButtonClass = (active: boolean) =>
    `flex-1 min-h-11 rounded-xl border px-3 py-2 text-sm font-medium cursor-pointer transition motion-reduce:transition-none ${
      active
        ? "bg-ember-500 text-white border-ember-500 hover:bg-ember-600"
        : "bg-white dark:bg-night-800 border-stone-300 dark:border-white/10 text-stone-700 dark:text-stone-200 hover:border-ember-500"
    }`;

  const onSubmit = async (values: CreateProposalValues) => {
    if (unknown) return;
    setSubmitError(null);
    try {
      await dispatch(createProposal(values)).unwrap();
    } catch (err) {
      if (classifyStockSubmitFailure(err) === "unknown") {
        setUnknown(true);
        return;
      }
      applyFieldErrors(err, form);
      setSubmitError(getApiMessage(err));
      return;
    }
    if (onSuccess)
      onSuccess({ kind: "proposal", qty: values.qty, unit: values.unit });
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
            placeholder="واحد را انتخاب کنید"
            options={unitOptions.map((u) => ({ value: u.id, label: u.label }))}
          />
        </div>
        {kind === "STOCK_IN" && (
          <PriceField
            control={form.control}
            name="unitPrice"
            label={`قیمت خرید هر ${unitShortLabel(watchedUnit)} (تومان)`}
          />
        )}
        {kind === "ADJUSTMENT" && (
          <div className="space-y-1">
            <span className="text-sm font-medium text-stone-700 dark:text-stone-300">
              جهت اصلاح
            </span>
            <div
              className="flex flex-wrap gap-2"
              role="group"
              aria-label="جهت اصلاح"
            >
              <button
                type="button"
                aria-pressed={adjustmentDirection === "IN"}
                onClick={() =>
                  form.setValue("adjustmentDirection", "IN", {
                    shouldValidate: true,
                  })
                }
                className={directionButtonClass(adjustmentDirection === "IN")}
              >
                افزایش
              </button>
              <button
                type="button"
                aria-pressed={adjustmentDirection === "OUT"}
                onClick={() =>
                  form.setValue("adjustmentDirection", "OUT", {
                    shouldValidate: true,
                  })
                }
                className={directionButtonClass(
                  adjustmentDirection === "OUT",
                )}
              >
                کاهش
              </button>
            </div>
            {directionError && (
              <p className="text-red-500 text-sm">
                {directionError.message}
              </p>
            )}
          </div>
        )}
        <InputField
          control={form.control}
          name="notes"
          label="توضیحات (اختیاری)"
        />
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
                وضعیت ثبت مشخص نیست؛ پیش از هر ثبت دوباره پیشنهادها را بررسی کنید.
              </p>
              <Link
                href="/dashboard/stock-proposals"
                className="mt-1 inline-flex min-h-11 items-center font-medium underline underline-offset-4 transition motion-reduce:transition-none"
              >
                مشاهده پیشنهادها
              </Link>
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
          {pending || form.formState.isSubmitting
            ? "لطفا صبر کنید..."
            : "ارسال درخواست"}
        </button>
      </div>
    </form>
  );
}
