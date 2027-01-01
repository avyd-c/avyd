"use client";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from "react";
import Link from "next/link";
import { useForm, useFieldArray, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { PackagePlus, Plus, Search, Trash2 } from "lucide-react";
import {
  upsertRecipeSchema,
  UpsertRecipeInput,
  UpsertRecipeValues,
  INVENTORY_UNIT_OPTIONS,
  unitShortLabel,
} from "../schemas";
import { InputField } from "@/components/forms/fields/InputField";
import { NumericField } from "@/components/forms/fields/NumericField";
import { SelectInput } from "@/components/forms/fields/SelectField";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  getInventoryItems,
  getRecipe,
  getRecipeVersions,
  upsertRecipe,
} from "@/store/inventory/action";
import { notifySuccess, notifyError } from "@/libs/toast";
import {
  applyFieldErrors,
  isApiEnvelopeError,
  isBareEnvelope,
} from "@/libs/api-errors";
import { formatNumber, formatPrice, parseNumericInput } from "@/libs/price";
import { normalizeSearchText } from "@/libs/search-text";
import {
  recipeDraftRowErrors,
  type RecipeDraft,
} from "@/features/inventory/recipe-draft";
import {
  compatibleUnitsForBaseUnit,
  recipeUiUnit,
  recipeUnitShortLabel,
  resolveRecipeUnitAfterMaterialChange,
} from "@/features/inventory/recipe-units";

type ItemsLoadState = "loading" | "ready" | "error";

interface WatchedIngredient {
  inventoryItemId?: unknown;
  qty?: unknown;
  unit?: unknown;
  notes?: unknown;
}

/**
 * A comparable snapshot of the recipe form, for the "nothing to save" check:
 * quantities as numbers (Persian digits included), notes trimmed, the unit
 * exactly as held ("" while unset).
 */
function serializeRecipe(values: {
  ingredients: readonly WatchedIngredient[];
  notes?: unknown;
}): string {
  return JSON.stringify({
    notes: String(values.notes ?? "").trim(),
    ingredients: (values.ingredients ?? []).map((ingredient) => ({
      inventoryItemId: String(ingredient.inventoryItemId ?? ""),
      qty:
        typeof ingredient.qty === "number" && Number.isFinite(ingredient.qty)
          ? ingredient.qty
          : parseNumericInput(String(ingredient.qty ?? "")),
      unit: String(ingredient.unit ?? ""),
      notes: String(ingredient.notes ?? "").trim(),
    })),
  });
}

/** A rejection that never reached the server has no envelope to show. */
function hasDefinitiveResponse(err: unknown): boolean {
  if (isApiEnvelopeError(err)) return true;
  if (isBareEnvelope(err)) {
    return typeof (err as { statusCode?: unknown }).statusCode === "number";
  }
  return false;
}

const searchInputClass =
  "w-full min-h-11 pl-4 pr-10 py-2 rounded-xl border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-900 dark:text-stone-100 transition motion-reduce:transition-none focus:outline-none focus:ring-2 focus:ring-ember-500";

export function RecipeForm({
  menuItemId,
  onSaved,
  onDirtyChange,
}: {
  menuItemId: string;
  onSaved: () => void;
  /**
   * Reports `formState.isDirty` (boolean changes only) so the full-page
   * editor shell can guard its back button. Optional: the modal embeds
   * (item row, item form) do not need it.
   */
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const dispatch = useAppDispatch();
  const pending = useAppSelector((state) => state.inventory.pending);
  const items = useAppSelector((state) => state.inventory.items);
  const recipe = useAppSelector((state) => state.inventory.recipe);
  const recipeVersions = useAppSelector(
    (state) => state.inventory.recipeVersions
  );

  const initialValues: UpsertRecipeInput = {
    menuItemId,
    ingredients: [{ inventoryItemId: "", qty: undefined as never, unit: "g" as const, notes: "" }],
    notes: "",
  };

  const form = useForm<UpsertRecipeInput, unknown, UpsertRecipeValues>({
    resolver: zodResolver(upsertRecipeSchema),
    defaultValues: initialValues,
    mode: "onChange",
  });

  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: "ingredients",
  });

  const [itemsState, setItemsState] = useState<ItemsLoadState>("loading");
  const [itemQuery, setItemQuery] = useState("");
  const [snapshot, setSnapshot] = useState(() =>
    serializeRecipe(initialValues)
  );
  const [uncertainSave, setUncertainSave] = useState(false);
  const submittingRef = useRef(false);

  // Report only dirty *changes*: the parent stores the boolean, and calling
  // it on every render would just bounce the same value back and forth.
  const onDirtyChangeRef = useRef(onDirtyChange);
  onDirtyChangeRef.current = onDirtyChange;
  const reportedDirtyRef = useRef(false);
  const formIsDirty = form.formState.isDirty;
  useEffect(() => {
    if (reportedDirtyRef.current !== formIsDirty) {
      reportedDirtyRef.current = formIsDirty;
      onDirtyChangeRef.current?.(formIsDirty);
    }
  }, [formIsDirty]);
  useEffect(
    () => () => {
      if (reportedDirtyRef.current) {
        reportedDirtyRef.current = false;
        onDirtyChangeRef.current?.(false);
      }
    },
    []
  );

  const loadItems = useCallback(() => {
    setItemsState("loading");
    return dispatch(getInventoryItems({ limit: 100 }))
      .unwrap()
      .then(() => setItemsState("ready"))
      .catch(() => setItemsState("error"));
  }, [dispatch]);

  useEffect(() => {
    void loadItems();
    // The slice holds one recipe at a time. Loading by id on mount is what
    // makes this form safe to open from an item row: it never edits the
    // previously opened item's ingredients as if they were this one's.
    void dispatch(getRecipe(menuItemId))
      .unwrap()
      .then((res) => {
        const data = (res as { data?: { recipe?: unknown } } | undefined)?.data;
        // Only a stored recipe has a registered cost to show; a failed
        // versions fetch simply leaves the line out.
        if (data?.recipe) {
          void dispatch(getRecipeVersions(menuItemId))
            .unwrap()
            .catch(() => undefined);
        }
      })
      .catch(() => undefined);
  }, [dispatch, loadItems, menuItemId]);

  useEffect(() => {
    const current = recipe?.recipe;
    if (current && current.menuItemId === menuItemId) {
      const loaded: UpsertRecipeInput = {
        menuItemId,
        ingredients: current.ingredients.map((ing) => ({
          inventoryItemId:
            typeof ing.inventoryItemId === "string"
              ? ing.inventoryItemId
              : String(ing.inventoryItemId),
          qty: ing.qty,
          // Legacy spellings fold to their UI unit; the quantity is kept
          // exactly as stored, even when the unit fits another family.
          unit: recipeUiUnit(ing.unit) as UpsertRecipeValues["ingredients"][number]["unit"],
          notes: ing.notes ?? "",
        })),
        notes: current.notes ?? "",
      };
      form.reset(loaded);
      setSnapshot(serializeRecipe(loaded));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recipe?.recipe._id, menuItemId]);

  const watchedIngredients = (useWatch({
    control: form.control,
    name: "ingredients",
  }) ?? []) as unknown as WatchedIngredient[];
  const watchedNotes = useWatch({ control: form.control, name: "notes" }) ?? "";

  const itemsById = useMemo(
    () =>
      new Map(items.map((item) => [item._id, { baseUnit: String(item.baseUnit) }])),
    [items]
  );

  // Row checks run on the same pure rules as the item form's recipe section,
  // once the warehouse list is actually here to check against.
  const rowErrors = useMemo<(string | null)[]>(() => {
    if (itemsState !== "ready") return watchedIngredients.map(() => null);
    const draft: RecipeDraft = {
      ingredients: watchedIngredients.map((ingredient) => ({
        inventoryItemId: String(ingredient.inventoryItemId ?? ""),
        qty:
          ingredient.qty === null ||
          ingredient.qty === undefined ||
          ingredient.qty === ""
            ? ""
            : String(ingredient.qty),
        unit: String(ingredient.unit ?? "") as RecipeDraft["ingredients"][number]["unit"],
        notes: String(ingredient.notes ?? ""),
      })),
      notes: String(watchedNotes ?? ""),
    };
    return recipeDraftRowErrors(draft, itemsById);
  }, [itemsState, itemsById, watchedIngredients, watchedNotes]);

  const hasRowError = rowErrors.some(Boolean);
  const isUnchanged =
    serializeRecipe({ ingredients: watchedIngredients, notes: watchedNotes }) ===
    snapshot;

  const queryNorm = normalizeSearchText(itemQuery);
  const filteredItems = useMemo(
    () =>
      queryNorm
        ? items.filter((item) =>
            normalizeSearchText(item.name).includes(queryNorm)
          )
        : items,
    [items, queryNorm]
  );

  const loadedRecipe =
    recipe?.recipe && recipe.recipe.menuItemId === menuItemId
      ? recipe.recipe
      : null;
  const loadedVersion =
    typeof loadedRecipe?.currentVersion === "number" &&
    loadedRecipe.currentVersion > 0
      ? loadedRecipe.currentVersion
      : null;
  // The registered cost is the version snapshot (`totalCostAtSave`), never
  // the live FIFO estimate the cost endpoint returns and never the
  // placeholder zeros the recipe read carries on its lines. It shows only
  // for the version the server says is current, and a failed fetch (or a
  // list that does not carry it yet) leaves the line out entirely.
  const loadedCost =
    loadedVersion !== null
      ? (recipeVersions.find((v) => v.version === loadedVersion)
          ?.totalCostAtSave ?? null)
      : null;

  const onSubmit = async (data: UpsertRecipeValues) => {
    // A second submit while one is in flight would mint a duplicate version.
    if (submittingRef.current) return;
    if (isUnchanged || hasRowError) return;
    submittingRef.current = true;
    setUncertainSave(false);
    try {
      const res = await dispatch(upsertRecipe(data)).unwrap();
      setSnapshot(serializeRecipe(data));
      notifySuccess(res.message, "رسپی ذخیره شد (نسخه جدید)");
      dispatch(getRecipe(menuItemId));
      dispatch(getRecipeVersions(menuItemId));
      onSaved();
    } catch (err) {
      if (!hasDefinitiveResponse(err)) {
        // No HTTP response: the save may well have landed. Say so, refetch
        // the stored recipe, and let the owner check instead of retrying
        // blindly (which would mint another version).
        setUncertainSave(true);
        void dispatch(getRecipe(menuItemId))
          .unwrap()
          .catch(() => undefined);
      } else {
        applyFieldErrors(err, form);
        notifyError(err);
      }
    } finally {
      submittingRef.current = false;
    }
  };

  const itemOptionsFor = (selectedItemId: string) => {
    const selected = items.find((item) => item._id === selectedItemId);
    const list =
      selected && !filteredItems.some((item) => item._id === selected._id)
        ? [selected, ...filteredItems]
        : filteredItems;
    return list.map((i) => ({
      value: i._id,
      label: `${i.name} — موجودی: ${formatNumber(i.currentStock)} ${
        recipeUnitShortLabel(i.baseUnit) || i.baseUnit
      }`,
    }));
  };

  /**
   * Reacting to a material change: `SelectInput` has no onChange prop, so
   * the row container listens for the material select's bubbled change and
   * re-derives the unit in the same commit — compatible units are kept,
   * incompatible ones unset rather than converted.
   */
  const handleRowChange = (event: ChangeEvent<HTMLDivElement>) => {
    const target = event.target as unknown as HTMLSelectElement;
    const match = /^ingredients\.(\d+)\.inventoryItemId$/.exec(target.name ?? "");
    if (!match) return;
    const rowIndex = Number(match[1]);
    const newItem = items.find((item) => item._id === target.value);
    if (!newItem) return;
    const previous = watchedIngredients[rowIndex];
    const previousQty = previous?.qty;
    const hasQty =
      (typeof previousQty === "number"
        ? previousQty
        : parseNumericInput(String(previousQty ?? ""))) > 0;
    const nextUnit = resolveRecipeUnitAfterMaterialChange(
      String(previous?.unit ?? ""),
      String(newItem.baseUnit),
      hasQty
    );
    // The path is built from the row index at runtime, so it goes through a
    // narrowly-typed setter instead of RHF's literal path generics.
    const setUnit = form.setValue as unknown as (
      path: string,
      value: unknown,
      options?: { shouldValidate?: boolean; shouldDirty?: boolean }
    ) => void;
    setUnit(`ingredients.${rowIndex}.unit`, nextUnit, {
      shouldValidate: true,
      shouldDirty: true,
    });
  };

  const submitDisabled =
    pending ||
    form.formState.isSubmitting ||
    isUnchanged ||
    hasRowError ||
    itemsState !== "ready";

  return (
    <form onSubmit={form.handleSubmit(onSubmit)}>
      <div className="p-4 space-y-4">
        <div className="space-y-1">
          <p className="text-sm text-stone-600 dark:text-stone-300">با ذخیره، نسخهٔ جدید رسپی ساخته می‌شود. نسخه‌های قبلی تغییر نمی‌کنند.</p>
          {(loadedVersion !== null || loadedCost !== null) && (
            <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone-500 dark:text-stone-400">
              {loadedVersion !== null && (
                <span>
                  نسخهٔ ثبت‌شده: {formatNumber(loadedVersion)}
                </span>
              )}
              {loadedCost !== null && (
                <span>
                  بهای ثبت‌شدهٔ نسخه: {formatPrice(loadedCost)}
                </span>
              )}
            </p>
          )}
        </div>

        {itemsState === "loading" && (
          <p className="text-sm text-stone-500 dark:text-stone-400">
            در حال دریافت مواد اولیه…
          </p>
        )}

        {itemsState === "error" && (
          <div className="rounded-xl border border-red-200 dark:border-red-500/30 bg-red-50 dark:bg-red-500/10 p-3 space-y-2">
            <p className="text-sm text-red-600 dark:text-red-400">
              دریافت مواد اولیه انجام نشد.
            </p>
            <button
              type="button"
              onClick={() => void loadItems()}
              className="min-h-11 inline-flex items-center justify-center px-4 rounded-xl border border-stone-300 dark:border-white/15 bg-white dark:bg-night-800 text-sm text-stone-700 dark:text-stone-200 hover:border-ember-500 transition motion-reduce:transition-none cursor-pointer"
            >
              تلاش مجدد
            </button>
          </div>
        )}

        {itemsState === "ready" && items.length === 0 && (
          <div className="rounded-xl border border-dashed border-stone-300 dark:border-white/15 p-4 text-center space-y-2">
            <p className="text-sm text-stone-600 dark:text-stone-300">
              هنوز ماده اولیه‌ای در انبار ثبت نشده است.
            </p>
            <Link
              href="/dashboard/inventory"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-ember-700 dark:text-ember-200 hover:underline transition motion-reduce:transition-none"
            >
              <PackagePlus size={16} />
              ساخت ماده اولیه در انبار
            </Link>
          </div>
        )}

        {items.length > 0 && (
          <div className="space-y-1">
            <label
              htmlFor="recipe-item-filter"
              className="text-sm font-medium text-stone-700 dark:text-stone-300"
            >
              جست‌وجوی ماده اولیه
            </label>
            <div className="relative">
              <Search
                size={16}
                className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 dark:text-stone-500"
              />
              <input
                id="recipe-item-filter"
                type="text"
                value={itemQuery}
                onChange={(event) => setItemQuery(event.target.value)}
                placeholder="مثلاً آرد"
                className={searchInputClass}
              />
            </div>
            {itemsState === "ready" && queryNorm && filteredItems.length === 0 && (
              <p className="text-sm text-stone-500 dark:text-stone-400">
                برای «{itemQuery.trim()}» ماده‌ای پیدا نشد
              </p>
            )}
          </div>
        )}

        {fields.map((field, index) => {
          const row = watchedIngredients[index];
          const selectedItemId = String(row?.inventoryItemId ?? "");
          const selectedItem = items.find((item) => item._id === selectedItemId);
          const compatible = selectedItem
            ? compatibleUnitsForBaseUnit(String(selectedItem.baseUnit))
            : [];
          const rowUnit = String(row?.unit ?? "");
          const singleUnit =
            compatible.length === 1 && rowUnit === compatible[0]
              ? compatible[0]
              : null;
          const rowError = rowErrors[index] ?? null;
          return (
            <div
              key={field.id}
              onChange={handleRowChange}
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
                    className="w-11 h-11 min-h-11 grid place-items-center rounded-lg hover:bg-red-500/10 text-red-500 transition cursor-pointer shrink-0"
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
                options={itemOptionsFor(selectedItemId)}
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <NumericField
                  control={form.control}
                  name={`ingredients.${index}.qty`}
                  label="مقدار مصرف"
                  placeholder="مثلاً ۱۵۰"
                />
                {singleUnit ? (
                  <div className="flex flex-col space-y-1">
                    <span className="text-sm font-medium text-stone-700 dark:text-stone-300">
                      واحد مصرف
                    </span>
                    <div
                      className="w-full min-h-11 flex items-center py-2 px-3 rounded-xl border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-900 dark:text-stone-100"
                      aria-label={`واحد مصرف: ${unitShortLabel(singleUnit)}`}
                    >
                      {unitShortLabel(singleUnit)}
                    </div>
                  </div>
                ) : (
                  <SelectInput
                    control={form.control}
                    name={`ingredients.${index}.unit`}
                    label="واحد مصرف"
                    placeholder="انتخاب واحد"
                    options={compatible.map((unit) => ({
                      value: unit,
                      label:
                        INVENTORY_UNIT_OPTIONS.find((option) => option.id === unit)
                          ?.label ?? unit,
                    }))}
                  />
                )}
              </div>
              {rowError && (
                <p className="text-red-500 text-sm">{rowError}</p>
              )}
              <InputField
                control={form.control}
                name={`ingredients.${index}.notes`}
                label="توضیح (اختیاری)"
                placeholder="مثلاً رنده‌شده"
              />
            </div>
          );
        })}

        <button
          type="button"
          onClick={() =>
            append({ inventoryItemId: "", qty: undefined as never, unit: "" as never, notes: "" })
          }
          className="inline-flex items-center gap-2 min-h-11 px-3 py-2 text-sm rounded-xl border border-dashed border-stone-300 dark:border-white/15 text-stone-600 dark:text-stone-300 hover:border-ember-500 hover:text-ember-700 dark:hover:text-ember-200 transition cursor-pointer w-full justify-center"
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
      </div>
      <div className="sticky bottom-0 z-10 -mx-5 sm:-mx-6 -mb-5 sm:-mb-6 border-t border-stone-200 dark:border-white/10 bg-white/95 dark:bg-night-800/95 backdrop-blur p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-4">
        {uncertainSave && (
          <p role="alert" className="text-sm text-red-500 mb-3">
            نتیجهٔ ذخیره هنوز مشخص نیست؛ ممکن است ذخیره انجام شده باشد.
            لطفاً بررسی کنید که رسپی ذخیره شده است یا نه و از ذخیرهٔ دوباره
            خودداری کنید.
          </p>
        )}
        {isUnchanged && !hasRowError && (
          <p className="text-xs text-stone-500 dark:text-stone-400 mb-2">
            تغییری برای ذخیره نیست
          </p>
        )}
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={submitDisabled}
            className="w-full sm:w-auto min-h-11 px-6 py-2.5 text-sm font-medium rounded-xl bg-ember-500 text-white hover:bg-ember-600 cursor-pointer transition motion-reduce:transition-none disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {pending || form.formState.isSubmitting
              ? "لطفا صبر کنید..."
              : "ذخیره رسپی"}
          </button>
        </div>
      </div>
    </form>
  );
}
