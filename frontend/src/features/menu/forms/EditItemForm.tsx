"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ChevronDown } from "lucide-react";
import { updateItemInput, updateItemSchema, updateItemValues } from "../schemas";
import { InputField } from "@/components/forms/fields/InputField";
import { PriceField } from "@/components/forms/fields/PriceField";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { FileUploadField } from "@/components/forms/fields/FileUploadField";
import { CheckBoxField } from "@/components/forms/fields/CheckBoxField";
import { updateItem } from "@/store/menu/action";
import { assignItemStation, getStations } from "@/store/station/action";
import { sortStations } from "@/features/kitchen/board";
import type { UploadProgress } from "@/store/menu/action";
import { TranslationsEditor } from "@/components/menus/TranslationsEditor";
import type { TranslationEntry } from "../languages";
import { DEFAULT_MENU_LANGUAGE } from "../languages";
import { notifySuccess, notifyError } from "@/libs/toast";
import { applyFieldErrors } from "@/libs/api-errors";
import { getUploadUrl } from "@/libs/menu-image";
import { isFeatureAllowed } from "@/store/subscription/format";
import { deleteRecipe, getRecipe } from "@/store/inventory/action";
import { RecipeSection } from "@/features/inventory/forms/RecipeSection";
import {
  emptyRecipeDraft,
  isRecipeDraftEmpty,
  recipeDraftError,
  recipeDraftsEqual,
  recipeFromWire,
  toRecipePayload,
  type RecipeDraft,
} from "@/features/inventory/recipe-draft";

interface EditItemFormProps {
  onClose: () => void;
  defaultValue: {
    id: string;
    name: string;
    description: string;
    price: number;
    available: boolean;
    image: string;
    translations?: TranslationEntry[];
  };
  /**
   * Optional owner of the submit. When it is given the form stops being a
   * self-contained editor: it validates and hands the values over, then
   * closes, and never dispatches `updateItem` and never toasts — the caller
   * decides how (and whether) the item is persisted. Used by the menu editor,
   * which saves the step itself.
   */
  onSubmit?: (values: updateItemValues) => void | Promise<void>;
}

/**
 * A rejected submit is otherwise a dead button: nothing is sent and the only
 * trace is a red line under whichever field failed, which the user may be
 * looking past. This says it happened, once, in Persian.
 */
const FORM_ERROR = "فرم کامل نیست. فیلدهای مشخص‌شده را بررسی کنید.";

/** Sentinel of the station select: unroute the item instead of routing it. */
const UNROUTED_STATION = "__none__";

export function EditItemForm({
  onClose,
  defaultValue,
  onSubmit: onSubmitProp,
}: EditItemFormProps) {
  const dispatch = useAppDispatch();
  const pending = useAppSelector((state) => state.menu.pending);
  const currentPlan = useAppSelector((state) => state.subscription.current);
  const stations = useAppSelector((state) => state.station.items);
  const recipeEnabled =
    !onSubmitProp &&
    (currentPlan === null ||
      isFeatureAllowed(currentPlan.plan.limits, "inventory"));
  const storedRecipe = useAppSelector((state) => state.inventory.recipe);
  const menuLanguages = useAppSelector(
    (state) => state.menu.menu?.languages ?? [DEFAULT_MENU_LANGUAGE]
  );
  const menuDefaultLanguage = useAppSelector(
    (state) => state.menu.menu?.defaultLanguage ?? DEFAULT_MENU_LANGUAGE
  );
  // Same reason as AddItemForm: the incompatible-unit check runs against
  // the warehouse items themselves, not only the section's normalization.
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
  const [recipe, setRecipe] = useState<RecipeDraft>(emptyRecipeDraft);
  const [originalRecipe, setOriginalRecipe] =
    useState<RecipeDraft>(emptyRecipeDraft);
  const [recipeError, setRecipeError] = useState<string | null>(null);
  // The station is a separate `/station/assign` write, not a field of the item
  // DTO, so it lives in local state: "" leaves the routing untouched,
  // UNROUTED clears it, any other value is a station id to route to.
  const [stationChoice, setStationChoice] = useState("");
  const controllerRef = useRef<AbortController | null>(null);

  const form = useForm<updateItemInput, unknown, updateItemValues>({
    resolver: zodResolver(updateItemSchema),
    defaultValues: {
      itemId: defaultValue.id,
      name: defaultValue.name,
      description: defaultValue.description,
      price: defaultValue.price,
      available: defaultValue.available,
      // The item's current path, so the field knows what it is keeping. The
      // thunk drops the key from the payload unless a new File replaced it.
      image: defaultValue.image ?? "",
      translations: (defaultValue.translations ?? []).map((t) => ({
        lang: t.lang,
        name: t.name ?? "",
        description: t.description ?? "",
      })),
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

  // Load the stored recipe once, so the section opens prefilled instead of
  // looking like this item never had ingredients.
  useEffect(() => {
    if (!recipeEnabled) return;
    void dispatch(getRecipe(defaultValue.id))
      .unwrap()
      .catch(() => {
        // A missing/foreign recipe is not an error the owner needs on opening
        // the form; an item without one is a valid starting point.
      });
  }, [dispatch, recipeEnabled, defaultValue.id]);

  // Adopt the fetched recipe for *this* item only. The inventory slice holds
  // one recipe at a time, so a stale row from the previously opened item must
  // not leak into this form.
  useEffect(() => {
    const wire = storedRecipe?.recipe;
    if (!recipeEnabled || !wire || wire.menuItemId !== defaultValue.id) return;
    const next = recipeFromWire(wire);
    setRecipe(next);
    setOriginalRecipe(next);
    setRecipeError(null);
  }, [recipeEnabled, storedRecipe, defaultValue.id]);

  // Station routing is an owner action on a saved item; the draft editor
  // (`onSubmitProp`) persists the row itself later, so the select is only
  // offered in the self-contained editor. A failed read leaves the select
  // with just «بدون تغییر» and never blocks the item save. The boolean (not
  // the callback) is the dependency: an inline `onSubmit` changes identity on
  // every parent render and would re-dispatch the read each time.
  const stationSelectEnabled = !onSubmitProp;
  useEffect(() => {
    if (!stationSelectEnabled) return;
    void dispatch(getStations({ limit: 100, isActive: true }))
      .unwrap()
      .catch(() => {});
  }, [dispatch, stationSelectEnabled]);

  const onInvalid = () => {
    setFormError(FORM_ERROR);
  };

  const handleCancelUpload = () => {
    controllerRef.current?.abort();
    setProgress(null);
  };

  const handleSubmit = async (data: updateItemValues) => {
    setFormError(null);
    if (onSubmitProp) {
      try {
        await onSubmitProp(data);
        onClose();
      } catch {
        // The owner of `onSubmit` reports its own failures. Toasting over them
        // would double-report, and dispatching here would duplicate a save it
        // has already made — so the form simply stays open.
      }
      return;
    }
    const recipeProblem = recipeEnabled
      ? recipeDraftError(recipe, itemsById)
      : null;
    if (recipeProblem) {
      setRecipeError(recipeProblem);
      return;
    }
    setRecipeError(null);

    const recipeRemoved =
      recipeEnabled &&
      !isRecipeDraftEmpty(originalRecipe) &&
      isRecipeDraftEmpty(recipe);
    const recipeChanged =
      recipeEnabled && !recipeDraftsEqual(recipe, originalRecipe);
    const inlineRecipe =
      recipeChanged && !recipeRemoved ? toRecipePayload(recipe) : undefined;

    const controller = new AbortController();
    controllerRef.current = controller;
    try {
      // `image` travels only when it changed: a new File uploads, and a
      // gallery path string (#118) re-points the item at an existing asset.
      // The current path (or a cleared field) is dropped so the backend keeps
      // the file it already has — sending an empty string would read as "no
      // image supplied" and be refused.
      const body: updateItemValues = { ...data };
      if (
        !(body.image instanceof File) &&
        (typeof body.image !== "string" ||
          body.image === "" ||
          body.image === defaultValue.image)
      )
        delete body.image;
      const res = await dispatch(
        updateItem({
          body: { ...body, ...(inlineRecipe ? { recipe: inlineRecipe } : {}) },
          onProgress: setProgress,
          signal: controller.signal,
        })
      ).unwrap();
      // Emptying the rows is the only way to remove a recipe; the delete is a
      // second request because the item route never deletes.
      if (recipeRemoved) {
        await dispatch(deleteRecipe(defaultValue.id)).unwrap();
      }
      // A station choice is a second, separate write; a failure keeps the
      // modal open so the routing can be retried without losing the form.
      if (stationChoice && !onSubmitProp) {
        await dispatch(
          assignItemStation({
            itemId: defaultValue.id,
            stationId:
              stationChoice === UNROUTED_STATION ? null : stationChoice,
          })
        ).unwrap();
      }
      notifySuccess(res.message, "آیتم به‌روزرسانی شد");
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
        {!onSubmitProp && (
          <div className="flex flex-col space-y-1">
            <label
              htmlFor="item-station"
              className="text-sm font-medium text-stone-700 dark:text-stone-300"
            >
              ایستگاه آماده‌سازی
              <span className="text-xs font-normal text-stone-500 dark:text-stone-400">
                {" "}
                (اختیاری)
              </span>
            </label>
            <div className="relative">
              <select
                id="item-station"
                value={stationChoice}
                onChange={(event) => setStationChoice(event.target.value)}
                className="w-full py-2 px-3 appearance-none cursor-pointer pe-8 rounded-xl border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-900 dark:text-stone-100 transition motion-reduce:transition-none focus:outline-none focus:ring-2 focus:ring-ember-500"
              >
                <option value="">بدون تغییر</option>
                <option value={UNROUTED_STATION}>بدون ایستگاه (حذف اتصال)</option>
                {sortStations(stations).map((station) => (
                  <option key={station.id} value={station.id}>
                    {station.name}
                  </option>
                ))}
              </select>
              <ChevronDown
                size={16}
                aria-hidden="true"
                className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-stone-500 dark:text-stone-400"
              />
            </div>
            <p className="text-xs text-stone-500 dark:text-stone-400">
              مسیر فعلی آیتم از سرور خوانده نمی‌شود؛ انتخاب یک ایستگاه آن را
              جایگزین می‌کند.
            </p>
          </div>
        )}
        <FileUploadField
          control={form.control}
          name="image"
          label="تصویر آیتم — بدون انتخاب، تصویر فعلی حفظ می‌شود"
          requirement="optional"
          progress={progress}
          processing={progress?.percent === 100}
          onCancel={handleCancelUpload}
          allowGallery
          existingUrl={
            defaultValue.image ? getUploadUrl(defaultValue.image) : undefined
          }
        />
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
              : "ذخیره تغییرات"}
          </button>
        </div>
      </div>
    </form>
  );
}
