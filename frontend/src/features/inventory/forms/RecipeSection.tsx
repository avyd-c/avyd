"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ChefHat,
  ChevronDown,
  PackagePlus,
  Plus,
  Trash2,
} from "lucide-react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { getInventoryItems } from "@/store/inventory/action";
import {
  INVENTORY_UNIT_OPTIONS,
  unitShortLabel,
} from "@/features/inventory/schemas";
import {
  compatibleUnitsForBaseUnit,
  isRecipeUnitCompatible,
  recipeUnitShortLabel,
  resolveRecipeUnitAfterMaterialChange,
} from "@/features/inventory/recipe-units";
import {
  newRecipeIngredient,
  recipeDraftRowErrors,
  type RecipeDraft,
} from "@/features/inventory/recipe-draft";
import { formatNumber, parseNumericInput } from "@/libs/price";
import { cn } from "@/libs/utils";

interface RecipeSectionProps {
  value: RecipeDraft;
  onChange: (value: RecipeDraft) => void;
  /** Plan gate: the warehouse is not in this plan, so there is no recipe. */
  enabled: boolean;
  disabled?: boolean;
  /** A form-level message from `recipeDraftError`, shown under the rows. */
  error?: string | null;
}

const inputClass =
  "w-full py-2 px-3 rounded-xl border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-900 dark:text-stone-100 transition motion-reduce:transition-none focus:outline-none focus:ring-2 focus:ring-ember-500 disabled:opacity-60";

/**
 * The recipe half of the item form.
 *
 * It is deliberately a controlled block, not a nested `useForm`: an item form
 * already carries name/price/image/translations, and the recipe is optional
 * for most owners. The block stays collapsed until asked for, so the item form
 * does not look like a warehouse form.
 *
 * A row only ever offers the units of its material's family (see
 * `recipe-units`): when exactly one unit fits it is shown as fixed text, and
 * a stored row whose unit belongs to another family keeps its quantity but
 * is named as an error instead of being silently rebased.
 */
export function RecipeSection({
  value,
  onChange,
  enabled,
  disabled = false,
  error,
}: RecipeSectionProps) {
  const dispatch = useAppDispatch();
  const items = useAppSelector((state) => state.inventory.items);
  const inventoryPending = useAppSelector((state) => state.inventory.pending);
  const [open, setOpen] = useState(value.ingredients.length > 0);

  useEffect(() => {
    if (!enabled) return;
    dispatch(getInventoryItems({ limit: 100, includeInactive: false }));
  }, [dispatch, enabled]);

  // A row restored from the server (edit mode) should not stay hidden behind a
  // collapsed section. Only auto-open; the owner can still close it.
  useEffect(() => {
    if (value.ingredients.length > 0) setOpen(true);
  }, [value.ingredients.length]);

  const options = useMemo(
    () =>
      items.map((item) => ({
        id: item._id,
        label: `${item.name} — موجودی ${formatNumber(item.currentStock)} ${
          recipeUnitShortLabel(item.baseUnit) || item.baseUnit
        }`,
        baseUnit: item.baseUnit,
      })),
    [items]
  );

  const itemsById = useMemo(
    () =>
      new Map(
        items.map((item) => [
          item._id,
          { baseUnit: String(item.baseUnit) },
        ])
      ),
    [items]
  );

  const rowErrors = useMemo(
    () => recipeDraftRowErrors(value, itemsById),
    [value, itemsById]
  );

  // A stored row from before unit-safety can carry a unit from another
  // family. Keep its quantity, but unset the unit: the row error then asks
  // for a unit (and the parent form's `recipeDraftError` blocks the save on
  // exactly that), instead of the incompatible unit reaching the wire.
  useEffect(() => {
    if (!enabled || items.length === 0) return;
    let changed = false;
    const ingredients = value.ingredients.map((row) => {
      if (!row.unit || !row.inventoryItemId) return row;
      const item = items.find((candidate) => candidate._id === row.inventoryItemId);
      if (!item || isRecipeUnitCompatible(String(item.baseUnit), row.unit)) {
        return row;
      }
      changed = true;
      return { ...row, unit: "" as const };
    });
    if (changed) onChange({ ...value, ingredients });
  }, [enabled, items, value, onChange]);

  if (!enabled) return null;

  const update = (next: RecipeDraft) => onChange(next);

  const setRow = (
    index: number,
    patch: Partial<RecipeDraft["ingredients"][number]>
  ) => {
    update({
      ...value,
      ingredients: value.ingredients.map((row, i) =>
        i === index ? { ...row, ...patch } : row
      ),
    });
  };

  const addRow = () => {
    update({ ...value, ingredients: [...value.ingredients, newRecipeIngredient()] });
    setOpen(true);
  };

  const removeRow = (index: number) => {
    update({
      ...value,
      ingredients: value.ingredients.filter((_, i) => i !== index),
    });
  };

  return (
    <section className="rounded-2xl border border-stone-200 dark:border-white/10 overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full flex items-center gap-3 p-3 text-start bg-stone-50 dark:bg-white/5 hover:bg-stone-100 dark:hover:bg-white/10 transition motion-reduce:transition-none cursor-pointer"
      >
        <span className="w-9 h-9 shrink-0 grid place-items-center rounded-xl bg-ember-500/10 text-ember-700 dark:text-ember-200">
          <ChefHat size={18} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-stone-900 dark:text-stone-100">
            رسپی و مواد اولیه
            <span className="text-xs font-normal text-stone-500 dark:text-stone-400">
              {" "}
              (اختیاری)
            </span>
          </span>
          <span className="block text-xs text-stone-500 dark:text-stone-400 truncate">
            {value.ingredients.length > 0
              ? `${formatNumber(value.ingredients.length)} ماده اولیه — بهای تمام‌شده خودکار محاسبه می‌شود`
              : "اگر این آیتم از انبار مواد مصرف می‌کند، همین‌جا تعریفش کنید"}
          </span>
        </span>
        <ChevronDown
          size={18}
          className={cn(
            "shrink-0 text-stone-400 transition-transform motion-reduce:transition-none",
            open && "rotate-180"
          )}
        />
      </button>

      {open && (
        <div className="p-3 space-y-3">
          {options.length === 0 ? (
            <div className="rounded-xl border border-dashed border-stone-300 dark:border-white/15 p-4 text-center space-y-2">
              <p className="text-sm text-stone-600 dark:text-stone-300">
                {inventoryPending
                  ? "در حال دریافت مواد اولیه…"
                  : "هنوز ماده اولیه‌ای در انبار ثبت نشده است."}
              </p>
              {!inventoryPending && (
                <Link
                  href="/dashboard/inventory"
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-ember-700 dark:text-ember-200 hover:underline transition motion-reduce:transition-none"
                >
                  <PackagePlus size={16} />
                  ساخت ماده اولیه در انبار
                </Link>
              )}
            </div>
          ) : (
            <>
              {value.ingredients.map((row, index) => {
                const selectedItem = items.find(
                  (candidate) => candidate._id === row.inventoryItemId
                );
                const compatible = selectedItem
                  ? compatibleUnitsForBaseUnit(selectedItem.baseUnit)
                  : [];
                const singleUnit =
                  compatible.length === 1 && row.unit === compatible[0]
                    ? compatible[0]
                    : null;
                const rowError = rowErrors[index] ?? null;
                return (
                  <div
                    key={index}
                    className="rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 p-3 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-stone-500 dark:text-stone-400">
                        ماده {formatNumber(index + 1)}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeRow(index)}
                        disabled={disabled}
                        aria-label={`حذف ماده ${formatNumber(index + 1)}`}
                        className="w-11 h-11 grid place-items-center rounded-lg text-red-500 hover:bg-red-500/10 transition motion-reduce:transition-none cursor-pointer disabled:opacity-50 shrink-0"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>

                    <label className="block space-y-1">
                      <span className="text-xs text-stone-600 dark:text-stone-300">
                        ماده اولیه
                      </span>
                      <select
                        value={row.inventoryItemId}
                        disabled={disabled}
                        onChange={(event) => {
                          const item = items.find(
                            (candidate) => candidate._id === event.target.value
                          );
                          setRow(index, {
                            inventoryItemId: event.target.value,
                            // Keep a compatible unit so a typed quantity keeps
                            // its meaning; unset it rather than guessing a
                            // conversion across families.
                            unit: item
                              ? resolveRecipeUnitAfterMaterialChange(
                                  row.unit,
                                  item.baseUnit,
                                  parseNumericInput(row.qty) > 0
                                )
                              : row.unit,
                          });
                        }}
                        className={inputClass}
                      >
                        <option value="" disabled hidden>
                          انتخاب از انبار
                        </option>
                        {options.map((option) => (
                          <option key={option.id} value={option.id}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                    </label>

                    <div className="grid grid-cols-2 gap-2">
                      <label className="block space-y-1">
                        <span className="text-xs text-stone-600 dark:text-stone-300">
                          مقدار مصرف
                        </span>
                        <input
                          type="text"
                          dir="ltr"
                          inputMode="decimal"
                          value={row.qty}
                          disabled={disabled}
                          onChange={(event) =>
                            setRow(index, { qty: event.target.value })
                          }
                          placeholder="مثلاً ۱۵۰"
                          className={inputClass}
                        />
                      </label>
                      {singleUnit ? (
                        <div className="space-y-1">
                          <span className="text-xs text-stone-600 dark:text-stone-300">
                            واحد مصرف
                          </span>
                          <div
                            className={`${inputClass} flex items-center min-h-11`}
                            aria-label={`واحد مصرف: ${unitShortLabel(singleUnit)}`}
                          >
                            {unitShortLabel(singleUnit)}
                          </div>
                        </div>
                      ) : (
                        <label className="block space-y-1">
                          <span className="text-xs text-stone-600 dark:text-stone-300">
                            واحد مصرف
                          </span>
                          <select
                            value={row.unit}
                            disabled={disabled}
                            onChange={(event) =>
                              setRow(index, {
                                unit: event.target.value as RecipeDraft["ingredients"][number]["unit"],
                              })
                            }
                            className={`${inputClass} cursor-pointer`}
                          >
                            <option value="" disabled hidden>
                              انتخاب واحد
                            </option>
                            {compatible.map((unit) => (
                              <option key={unit} value={unit}>
                                {INVENTORY_UNIT_OPTIONS.find(
                                  (option) => option.id === unit
                                )?.label ?? unit}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                    </div>

                    {rowError && (
                      <p className="text-sm text-red-500">{rowError}</p>
                    )}

                    <input
                      type="text"
                      aria-label="توضیح ماده"
                      value={row.notes}
                      disabled={disabled}
                      onChange={(event) =>
                        setRow(index, { notes: event.target.value })
                      }
                      placeholder="توضیح این ماده (اختیاری)، مثلاً رنده‌شده"
                      className={inputClass}
                    />
                  </div>
                );
              })}

              <button
                type="button"
                onClick={addRow}
                disabled={disabled}
                className="w-full min-h-11 inline-flex items-center justify-center gap-2 rounded-xl border border-dashed border-stone-300 dark:border-white/15 px-3 py-2.5 text-sm text-stone-600 dark:text-stone-300 hover:border-ember-500 hover:text-ember-700 dark:hover:text-ember-200 transition motion-reduce:transition-none cursor-pointer disabled:opacity-50"
              >
                <Plus size={16} />
                افزودن ماده اولیه
              </button>
            </>
          )}

          {value.ingredients.length > 0 && (
            <label className="block space-y-1">
              <span className="text-xs text-stone-600 dark:text-stone-300">
                یادداشت رسپی (اختیاری)
              </span>
              <input
                type="text"
                value={value.notes}
                disabled={disabled}
                onChange={(event) =>
                  update({ ...value, notes: event.target.value })
                }
                placeholder="مثلاً مواد این رسپی برای یک پرس است"
                className={inputClass}
              />
            </label>
          )}

          {error && !rowErrors.some(Boolean) && (
            <p role="alert" className="text-sm text-red-500">
              {error}
            </p>
          )}

          <p className="text-xs text-stone-500 dark:text-stone-400">
            هر ذخیره یک نسخه جدید می‌سازد؛ نسخه‌های قبلی و بهای تمام‌شده‌شان
            حفظ می‌شود.
          </p>
        </div>
      )}
    </section>
  );
}

export default RecipeSection;
