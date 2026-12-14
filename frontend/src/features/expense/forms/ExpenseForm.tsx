"use client";

import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  EXPENSE_CATEGORY_OPTIONS,
  expenseSchema,
  type ExpenseInput,
  type ExpenseValues,
} from "../schemas";
import {
  emptyExpenseFormValues,
  expenseFormToCreatePayload,
  expenseFormToUpdatePayload,
  expenseId,
  expenseToFormValues,
  type ExpenseType,
} from "../expense";
import { InputField } from "@/components/forms/fields/InputField";
import { PriceField } from "@/components/forms/fields/PriceField";
import { SelectInput } from "@/components/forms/fields/SelectField";
import { JalaliDateField } from "@/components/forms/fields/JalaliDateField";
import { ReceiptPicker } from "./ReceiptPicker";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { createExpense, updateExpense } from "@/store/expense/action";
import { notifyError, notifySuccess } from "@/libs/toast";
import { applyFieldErrors } from "@/libs/api-errors";

interface ExpenseFormProps {
  /** Existing row for edit; absent for create. */
  expense?: ExpenseType | null;
  onClose: () => void;
}

/**
 * Create/edit modal body. The wire body is built by the pure mappers in
 * `features/expense/expense.ts`, so the form never hand-assembles a payload.
 */
export function ExpenseForm({ expense, onClose }: ExpenseFormProps) {
  const dispatch = useAppDispatch();
  const pending = useAppSelector((state) => state.expense.pending);

  const form = useForm<ExpenseInput, unknown, ExpenseValues>({
    resolver: zodResolver(expenseSchema),
    defaultValues: expense
      ? expenseToFormValues(expense)
      : emptyExpenseFormValues(),
    mode: "onChange",
  });

  const onSubmit = async (values: ExpenseValues) => {
    try {
      const res = expense
        ? await dispatch(
            updateExpense(expenseFormToUpdatePayload(expenseId(expense), values))
          ).unwrap()
        : await dispatch(createExpense(expenseFormToCreatePayload(values))).unwrap();
      notifySuccess(res.message, expense ? "هزینه ویرایش شد" : "هزینه ثبت شد");
      onClose();
    } catch (err) {
      applyFieldErrors(err, form);
      notifyError(err);
    }
  };

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} noValidate>
      <div className="space-y-4 p-4">
        <SelectInput
          control={form.control}
          name="category"
          label="دسته‌بندی"
          requirement="required"
          placeholder="انتخاب دسته"
          options={EXPENSE_CATEGORY_OPTIONS.map((option) => ({
            value: option.id,
            label: option.label,
          }))}
        />
        <PriceField
          control={form.control}
          name="amount"
          label="مبلغ (تومان)"
          requirement="required"
        />
        <JalaliDateField
          control={form.control}
          name="date"
          label="تاریخ هزینه"
          placeholder="انتخاب تاریخ هزینه"
        />
        <InputField
          control={form.control}
          name="note"
          label="توضیحات"
          requirement="optional"
          placeholder="مثلاً اجاره آبان یا خرید لوازم"
        />
        <Controller
          control={form.control}
          name="receiptMediaId"
          render={({ field }) => (
            <ReceiptPicker
              value={field.value ?? ""}
              onChange={field.onChange}
            />
          )}
        />
      </div>

      <div className="flex justify-end gap-2 border-t border-stone-200 p-4 dark:border-white/10">
        <button
          type="button"
          onClick={onClose}
          className="cursor-pointer rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm text-stone-700 transition hover:border-ember-500 motion-reduce:transition-none dark:border-white/10 dark:bg-night-800 dark:text-stone-200"
        >
          لغو
        </button>
        <button
          type="submit"
          disabled={pending || form.formState.isSubmitting}
          className="cursor-pointer rounded-xl bg-ember-500 px-4 py-2 text-sm text-white transition hover:bg-ember-600 motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-50"
        >
          {pending || form.formState.isSubmitting
            ? "لطفا صبر کنید..."
            : "ذخیره"}
        </button>
      </div>
    </form>
  );
}
