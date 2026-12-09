"use client";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  createInventoryItemSchema,
  CreateInventoryItemInput,
  CreateInventoryItemValues,
  INVENTORY_UNIT_OPTIONS,
} from "../schemas";
import { InputField } from "@/components/forms/fields/InputField";
import { NumericField } from "@/components/forms/fields/NumericField";
import { SelectInput } from "@/components/forms/fields/SelectField";
import { CheckBoxField } from "@/components/forms/fields/CheckBoxField";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { createInventoryItem } from "@/store/inventory/action";
import { notifySuccess, notifyError } from "@/libs/toast";
import { applyFieldErrors } from "@/libs/api-errors";

export function InventoryItemForm({ onClose }: { onClose: () => void }) {
  const dispatch = useAppDispatch();
  const pending = useAppSelector((state) => state.inventory.pending);

  const form = useForm<CreateInventoryItemInput, unknown, CreateInventoryItemValues>({
    resolver: zodResolver(createInventoryItemSchema),
    defaultValues: { unit: "kg", minStock: 0, description: "", allowNegative: false },
    mode: "onChange",
  });

  const onSubmit = async (data: CreateInventoryItemValues) => {
    try {
      const res = await dispatch(createInventoryItem(data)).unwrap();
      notifySuccess(res.message, "آیتم انبار ساخته شد");
      onClose();
    } catch (err) {
      applyFieldErrors(err, form);
      notifyError(err);
    }
  };

  return (
    <form onSubmit={form.handleSubmit(onSubmit)}>
      <div className="p-4 space-y-4">
        <InputField
          control={form.control}
          name="name"
          label="نام آیتم"
          placeholder="مثلاً آرد، گوشت، پنیر..."
        />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <SelectInput
            control={form.control}
            name="unit"
            label="واحد اندازه‌گیری"
            placeholder="انتخاب واحد"
            options={INVENTORY_UNIT_OPTIONS.map((u) => ({
              value: u.id,
              label: u.label,
            }))}
          />
          <NumericField
            control={form.control}
            name="minStock"
            label="حداقل موجودی"
            placeholder="مثلاً ۵"
          />
        </div>
        <InputField
          control={form.control}
          name="description"
          label="توضیحات"
          placeholder="توضیح اختیاری"
        />
        <CheckBoxField
          control={form.control}
          name="allowNegative"
          label="اجازه موجودی منفی"
        />
        <p className="text-xs text-stone-500 dark:text-stone-400">
          حداقل موجودی با همان واحد انتخاب‌شده ذخیره می‌شود. قیمت‌ها به‌صورت
          خودکار از بچ‌ها محاسبه می‌شوند.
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
          {pending || form.formState.isSubmitting ? "لطفا صبر کنید..." : "ذخیره"}
        </button>
      </div>
    </form>
  );
}
