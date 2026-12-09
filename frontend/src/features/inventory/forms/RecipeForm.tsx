"use client";
import { useEffect } from "react";
import { useForm, useFieldArray } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Plus, Trash2 } from "lucide-react";
import {
  upsertRecipeSchema,
  UpsertRecipeInput,
  UpsertRecipeValues,
  INVENTORY_UNIT_OPTIONS,
} from "../schemas";
import { InputField } from "@/components/forms/fields/InputField";
import { NumericField } from "@/components/forms/fields/NumericField";
import { SelectInput } from "@/components/forms/fields/SelectField";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  getInventoryItems,
  getRecipe,
  getRecipeCost,
  upsertRecipe,
} from "@/store/inventory/action";
import { notifySuccess, notifyError } from "@/libs/toast";
import { applyFieldErrors } from "@/libs/api-errors";
import { formatNumber } from "@/libs/price";

export function RecipeForm({
  menuItemId,
  onSaved,
}: {
  menuItemId: string;
  onSaved: () => void;
}) {
  const dispatch = useAppDispatch();
  const pending = useAppSelector((state) => state.inventory.pending);
  const items = useAppSelector((state) => state.inventory.items);
  const recipe = useAppSelector((state) => state.inventory.recipe);

  const form = useForm<UpsertRecipeInput, unknown, UpsertRecipeValues>({
    resolver: zodResolver(upsertRecipeSchema),
    defaultValues: {
      menuItemId,
      ingredients: [{ inventoryItemId: "", qty: undefined as never, unit: "g" as const, notes: "" }],
      notes: "",
    },
    mode: "onChange",
  });

  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: "ingredients",
  });

  useEffect(() => {
    dispatch(getInventoryItems({ limit: 100 }));
    // The slice holds one recipe at a time. Loading by id on mount is what
    // makes this form safe to open from an item row: it never edits the
    // previously opened item's ingredients as if they were this one's.
    void dispatch(getRecipe(menuItemId))
      .unwrap()
      .catch(() => undefined);
  }, [dispatch, menuItemId]);

  useEffect(() => {
    const current = recipe?.recipe;
    if (current && current.menuItemId === menuItemId) {
      form.reset({
        menuItemId,
        ingredients: current.ingredients.map((ing) => ({
          inventoryItemId:
            typeof ing.inventoryItemId === "string"
              ? ing.inventoryItemId
              : String(ing.inventoryItemId),
          qty: ing.qty,
          unit: (ing.unit === "pcs" ? "عدد" : ing.unit) as UpsertRecipeValues["ingredients"][number]["unit"],
          notes: ing.notes ?? "",
        })),
        notes: current.notes ?? "",
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recipe?.recipe._id, menuItemId]);

  const onSubmit = async (data: UpsertRecipeValues) => {
    try {
      const res = await dispatch(upsertRecipe(data)).unwrap();
      notifySuccess(res.message, "رسپی ذخیره شد (نسخه جدید)");
      dispatch(getRecipe(menuItemId));
      dispatch(getRecipeCost({ menuItemId }));
      onSaved();
    } catch (err) {
      applyFieldErrors(err, form);
      notifyError(err);
    }
  };

  const itemOptions = items.map((i) => ({
    value: i._id,
    label: `${i.name} — موجودی: ${formatNumber(i.currentStock)} ${i.baseUnit}`,
  }));

  return (
    <form onSubmit={form.handleSubmit(onSubmit)}>
      <div className="p-4 space-y-4">
        {fields.map((field, index) => (
          <div
            key={field.id}
            className="rounded-xl border border-stone-200 dark:border-white/10 p-3 space-y-3 bg-stone-50 dark:bg-white/5"
          >
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <span className="text-sm font-medium text-stone-700 dark:text-stone-300 min-w-0">
                ماده {formatNumber(index + 1)}
              </span>
              {fields.length > 1 && (
                <button
                  type="button"
                  onClick={() => remove(index)}
                  className="w-9 h-9 grid place-items-center rounded-lg hover:bg-red-500/10 text-red-500 transition cursor-pointer shrink-0"
                  aria-label="حذف ماده"
                >
                  <Trash2 size={16} />
                </button>
              )}
            </div>
            <SelectInput
              control={form.control}
              name={`ingredients.${index}.inventoryItemId`}
              label="ماده اولیه"
              placeholder="انتخاب از انبار"
              options={itemOptions}
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <NumericField
                control={form.control}
                name={`ingredients.${index}.qty`}
                label="مقدار مصرف"
                placeholder="مثلاً ۱۵۰"
              />
              <SelectInput
                control={form.control}
                name={`ingredients.${index}.unit`}
                label="واحد مصرف"
                placeholder="واحد"
                options={INVENTORY_UNIT_OPTIONS.map((u) => ({
                  value: u.id,
                  label: u.label,
                }))}
              />
            </div>
            <InputField
              control={form.control}
              name={`ingredients.${index}.notes`}
              label="توضیح (اختیاری)"
              placeholder="مثلاً رنده‌شده"
            />
          </div>
        ))}

        <button
          type="button"
          onClick={() =>
            append({ inventoryItemId: "", qty: undefined as never, unit: "g" as const, notes: "" })
          }
          className="inline-flex items-center gap-2 px-3 py-2 text-sm rounded-xl border border-dashed border-stone-300 dark:border-white/15 text-stone-600 dark:text-stone-300 hover:border-ember-500 hover:text-ember-700 dark:hover:text-ember-200 transition cursor-pointer w-full justify-center"
        >
          <Plus size={16} />
          افزودن ماده اولیه
        </button>

        <InputField
          control={form.control}
          name="notes"
          label="یادداشت رسپی"
          placeholder="اختیاری"
        />
        <p className="text-xs text-stone-500 dark:text-stone-400">
          هر ذخیره یک نسخه جدید می‌سازد؛ نسخه‌های قبلی و قیمت تمام‌شده تاریخی
          آن‌ها حفظ می‌شود. قیمت تمام‌شده به‌صورت خودکار و به‌روز محاسبه
          می‌شود.
        </p>
      </div>
      <div className="sticky bottom-0 z-10 -mx-5 sm:-mx-6 -mb-5 sm:-mb-6 flex justify-end gap-2 border-t border-stone-200 dark:border-white/10 bg-white/95 dark:bg-night-800/95 backdrop-blur p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-4">
        <button
          type="submit"
          disabled={pending || form.formState.isSubmitting}
          className="w-full sm:w-auto px-6 py-2.5 text-sm font-medium rounded-xl bg-ember-500 text-white hover:bg-ember-600 cursor-pointer transition motion-reduce:transition-none disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {pending || form.formState.isSubmitting
            ? "لطفا صبر کنید..."
            : "ذخیره رسپی"}
        </button>
      </div>
    </form>
  );
}
