"use client";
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
import { notifySuccess, notifyError } from "@/libs/toast";
import { applyFieldErrors } from "@/libs/api-errors";
import {
  baseUnitLabel,
  fromBaseQuantity,
  naturalUnitForBase,
} from "../stock";

export function UpdateInventoryItemForm({
  item,
  onClose,
}: {
  item: InventoryItemType;
  onClose: () => void;
}) {
  const dispatch = useAppDispatch();
  const pending = useAppSelector((state) => state.inventory.pending);
  const naturalUnit = naturalUnitForBase(item.baseUnit);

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
    try {
      const res = await dispatch(
        updateInventoryItem({ ...data, itemId: item._id }),
      ).unwrap();
      notifySuccess(res.message, "آیتم انبار به‌روزرسانی شد");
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
        <InputField
          control={form.control}
          name="name"
          label="نام آیتم"
          placeholder="مثلاً آرد، گوشت، پنیر..."
        />
        <NumericField
          control={form.control}
          name="minStock"
          label={`حداقل موجودی (${unitShortLabel(naturalUnit)})`}
          placeholder="مثلاً ۵"
        />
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
          حداقل موجودی را با واحدی که خودتان می‌خرید ({unitShortLabel(naturalUnit)})
          وارد کنید؛ سرور آن را به واحد پایه‌ی {baseUnitLabel(item.baseUnit)}{" "}
          تبدیل می‌کند. واحد پایه تغییر نمی‌کند.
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
