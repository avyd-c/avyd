"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { cerateItemInput, cerateItemSchema, cerateItemValues } from "../schemas";
import { InputField } from "@/components/forms/fields/InputField";
import { PriceField } from "@/components/forms/fields/PriceField";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { FileUploadField } from "@/components/forms/fields/FileUploadField";
import { CheckBoxField } from "@/components/forms/fields/CheckBoxField";
import { TranslationsEditor } from "@/components/menus/TranslationsEditor";
import { DEFAULT_MENU_LANGUAGE } from "../languages";
import { createItem } from "@/store/menu/action";
import type { UploadProgress } from "@/store/menu/action";
import { notifySuccess, notifyError } from "@/libs/toast";
import { applyFieldErrors } from "@/libs/api-errors";
import { isFeatureAllowed } from "@/store/subscription/format";
import { RecipeSection } from "@/features/inventory/forms/RecipeSection";
import {
  emptyRecipeDraft,
  recipeDraftError,
  recipeFromWire,
  toRecipePayload,
  type RecipeDraft,
  type RecipePayload,
} from "@/features/inventory/recipe-draft";

interface AddItemFormProps {
  onClose: () => void;
  categoryId: string;
  /**
   * A recipe already collected for an unsaved draft row. Reopening its modal
   * must not silently drop it — `ItemRow` carries the value for exactly this.
   */
  defaultRecipe?: RecipePayload;
  /**
   * Optional owner of the submit. When it is given the form stops being a
   * self-contained editor: it validates and hands the values over, then
   * closes, and never dispatches `createItem` and never toasts — the caller
   * decides how (and whether) the item is persisted. Used by the menu editor,
   * which saves the step itself.
   */
  onSubmit?: (
    values: cerateItemValues & { recipe?: RecipePayload }
  ) => void | Promise<void>;
}

/**
 * A rejected submit is otherwise a dead button: nothing is sent and the only
 * trace is a red line under whichever field failed, which the user may be
 * looking past. This says it happened, once, in Persian.
 */
const FORM_ERROR = "فرم کامل نیست. فیلدهای مشخص‌شده را بررسی کنید.";

export function AddItemForm({
  onClose,
  categoryId,
  defaultRecipe,
  onSubmit: onSubmitProp,
}: AddItemFormProps) {
  const dispatch = useAppDispatch();
  const pending = useAppSelector((state) => state.menu.pending);
  const currentPlan = useAppSelector((state) => state.subscription.current);
  // `null` is "not loaded yet": stay permissive, like the recipes page, and
  // let the server be the gate. A loaded plan without the warehouse hides the
  // section entirely.
  const recipeEnabled =
    currentPlan === null ||
    isFeatureAllowed(currentPlan.plan.limits, "inventory");
  const menuLanguages = useAppSelector(
    (state) => state.menu.menu?.languages ?? [DEFAULT_MENU_LANGUAGE]
  );
  const menuDefaultLanguage = useAppSelector(
    (state) => state.menu.menu?.defaultLanguage ?? DEFAULT_MENU_LANGUAGE
  );
  // The row check needs each material's base unit, not just the section's
  // unset-on-load normalization — submitting before the warehouse list
  // settles must not leak a cross-family unit to the server.
  const inventoryItems = useAppSelector((state) => state.inventory.items);
  const itemsById = useMemo(
    () =>
      new Map(inventoryItems.map((item) => [item._id, { baseUnit: item.baseUnit }])),
    [inventoryItems]
  );

  // Upload progress is per-request, and the slice has one shared `pending`
  // flag — so it is local state, not a slice field (CONVENTIONS-frontend.md).
  const [progress, setProgress] = useState<UploadProgress | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [recipe, setRecipe] = useState<RecipeDraft>(() =>
    defaultRecipe ? recipeFromWire(defaultRecipe) : emptyRecipeDraft()
  );
  const [recipeError, setRecipeError] = useState<string | null>(null);
  const controllerRef = useRef<AbortController | null>(null);

  const form = useForm<cerateItemInput, unknown, cerateItemValues>({
    resolver: zodResolver(cerateItemSchema),
    defaultValues: {
      categoryId,
      available: true,
    },
    mode: "onChange",
  });

  // The auto-translate button needs the item's own default-language text as its
  // source. `useWatch` rather than `form.watch` in render: the latter re-renders
  // this whole form — previews, uploads, the translation rows — on every
  // keystroke in the name box.
  const sourceName = useWatch({ control: form.control, name: "name" });
  const sourceDescription = useWatch({
    control: form.control,
    name: "description",
  });

  // Drop the form-level message as soon as the form is valid again, so a
  // corrected field is visibly acknowledged instead of leaving stale warning.
  useEffect(() => {
    if (form.formState.isValid) setFormError(null);
  }, [form.formState.isValid]);

  const onInvalid = () => {
    setFormError(FORM_ERROR);
  };

  const handleCancelUpload = () => {
    controllerRef.current?.abort();
    setProgress(null);
  };

  const handleSubmit = async (data: cerateItemValues) => {
    setFormError(null);
    // Recipe rows are not part of the zod schema, so they are validated here
    // and the first bad row is named before anything leaves the browser.
    const inlineRecipe = recipeEnabled ? toRecipePayload(recipe) : undefined;
    const recipeProblem = recipeEnabled
      ? recipeDraftError(recipe, itemsById)
      : null;
    if (recipeProblem) {
      setRecipeError(recipeProblem);
      return;
    }
    setRecipeError(null);

    if (onSubmitProp) {
      try {
        await onSubmitProp({
          ...data,
          ...(inlineRecipe ? { recipe: inlineRecipe } : {}),
        });
        onClose();
      } catch {
        // The owner of `onSubmit` reports its own failures. Toasting over them
        // would double-report, and dispatching here would duplicate a save it
        // has already made — so the form simply stays open.
      }
      return;
    }

    const controller = new AbortController();
    controllerRef.current = controller;
    try {
      const res = await dispatch(
        createItem({
          body: { ...data, ...(inlineRecipe ? { recipe: inlineRecipe } : {}) },
          onProgress: setProgress,
          signal: controller.signal,
        })
      ).unwrap();
      notifySuccess(res.message, "آیتم اضافه شد");
      onClose();
    } catch (err) {
      // A user-cancelled upload rejects when axios aborts: the request never
      // completed, so there is no field error to map and no toast to show.
      if (controller.signal.aborted) return;
      applyFieldErrors(err, form);
      notifyError(err);
    } finally {
      // Progress must not survive the request, successful or not — otherwise
      // the next modal opens showing a bar for an upload that already ended.
      setProgress(null);
      controllerRef.current = null;
    }
  };

  return (
    <form onSubmit={form.handleSubmit(handleSubmit, onInvalid)}>
      <div className="p-4 space-y-4">
        <InputField
          control={form.control}
          name="name"
          placeholder="مثلاً پیتزا پپرونی"
          label="نام آیتم"
          requirement="required"
        />
        <InputField
          control={form.control}
          name="description"
          placeholder="توضیح کوتاهی درباره مواد و طعم آیتم"
          label="توضیحات"
          requirement="optional"
        />
        <div className="flex items-center gap-4">
          <div className="flex-1">
            <PriceField
              control={form.control}
              name="price"
              id="item-price"
              label="قیمت (تومان)"
              requirement="required"
            />
          </div>
          <CheckBoxField
            control={form.control}
            name="available"
            label="موجود"
          />
        </div>
        <FileUploadField
          control={form.control}
          name="image"
          label="تصویر آیتم"
          requirement="required"
          progress={progress}
          processing={progress?.percent === 100}
          onCancel={handleCancelUpload}
          allowGallery
        />
        {/* Both paths show it: the wizard saves the item itself, and the draft
            editor carries the recipe into the page's save sequencer. */}
        {recipeEnabled && (
          <RecipeSection
            value={recipe}
            onChange={(next) => {
              setRecipe(next);
              if (recipeError) setRecipeError(null);
            }}
            enabled={recipeEnabled}
            disabled={pending || form.formState.isSubmitting}
            error={recipeError}
          />
        )}
        <TranslationsEditor
          control={form.control}
          name="translations"
          languages={menuLanguages}
          defaultLanguage={menuDefaultLanguage}
          fields={["name", "description"]}
          nameLabel="نام آیتم"
          descriptionLabel="توضیحات آیتم"
          setValue={form.setValue}
          sourceName={sourceName}
          sourceDescription={sourceDescription}
        />
      </div>

      <div className="sticky bottom-0 z-10 -mx-5 sm:-mx-6 -mb-5 sm:-mb-6 border-t border-stone-200 dark:border-white/10 bg-white/95 dark:bg-night-800/95 backdrop-blur p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-4 space-y-2">
        {formError && (
          <p role="alert" className="text-red-500 text-sm">
            {formError}
          </p>
        )}
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 sm:flex-none sm:px-4 py-2.5 text-sm rounded-xl bg-white dark:bg-night-800 border border-stone-300 dark:border-white/10 text-stone-700 dark:text-stone-200 hover:border-ember-500 cursor-pointer transition motion-reduce:transition-none"
          >
            لغو
          </button>
          <button
            type="submit"
            disabled={pending || form.formState.isSubmitting}
            className="flex-[2] sm:flex-none sm:px-6 py-2.5 text-sm font-medium rounded-xl bg-ember-500 text-white hover:bg-ember-600 cursor-pointer transition motion-reduce:transition-none disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {pending || form.formState.isSubmitting
              ? "لطفا صبر کنید..."
              : "ذخیره آیتم و رسپی"}
          </button>
        </div>
      </div>
    </form>
  );
}
