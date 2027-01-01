"use client";

/**
 * The full-page item editor for `/dashboard/menus/[id]` (Round B).
 *
 * One editor, two wire shapes: creating goes through `cerateItemSchema` +
 * `createItem`, editing through `updateItemSchema` + `updateItem`, so the
 * two modes keep their own correctly-typed forms (the Add/EditItemForm
 * pattern) and share only the field layout below. Saving is immediate —
 * unlike the wizard's draft modals this editor persists on «ذخیرهٔ آیتم» and
 * reports the created id so the page can reveal the new row.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  useForm,
  useWatch,
  type Control,
  type FieldErrors,
  type Path,
  type UseFormSetValue,
} from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ChevronDown } from "lucide-react";
import ConfirmDialog from "@/components/ConfirmDialog";
import { Button } from "@/components/Button";
import { CheckBoxField } from "@/components/forms/fields/CheckBoxField";
import { FileUploadField } from "@/components/forms/fields/FileUploadField";
import { InputField } from "@/components/forms/fields/InputField";
import { PriceField } from "@/components/forms/fields/PriceField";
import { MenuEditorShell } from "@/components/menus/MenuEditorShell";
import { TranslationsEditor } from "@/components/menus/TranslationsEditor";
import {
  cerateItemSchema,
  updateItemSchema,
  type cerateItemInput,
  type cerateItemValues,
  type updateItemInput,
  type updateItemValues,
} from "@/features/menu/schemas";
import {
  captureNewId,
  collectMenuIds,
  type ItemRow,
} from "@/features/menu/editor-draft";
import { DEFAULT_MENU_LANGUAGE } from "@/features/menu/languages";
import { sortStations } from "@/features/kitchen/board";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  createItem,
  updateItem,
  type UploadProgress,
} from "@/store/menu/action";
import { assignItemStation, getStations } from "@/store/station/action";
import { applyFieldErrors } from "@/libs/api-errors";
import { getUploadUrl } from "@/libs/menu-image";
import { cn } from "@/libs/utils";
import { notifyError, notifySuccess } from "@/libs/toast";

/* ------------------------------------------------------------------ shared */

const FORM_ERROR = "فرم کامل نیست. فیلدهای مشخص‌شده را بررسی کنید.";

/** Sentinel of the station select: unroute the item instead of routing it. */
const UNROUTED_STATION = "__none__";

interface ItemEditorProps {
  categoryName: string;
  /**
   * The row being edited. `null` (or an id-less row) means create, with the
   * target category named by `categoryId`.
   */
  initial?: ItemRow | null;
  categoryId?: string;
  onClose: () => void;
  /** Called after a successful save; `createdId` is set only on create. */
  onSaved: (createdId?: string) => void;
  onDirtyChange?: (dirty: boolean) => void;
}

/**
 * Report a dirty boolean to the page — changes only, plus a final `false`
 * on unmount, so the page's leave guard never keeps a stale `true` from an
 * editor that is already gone.
 */
function useReportDirty(
  dirty: boolean,
  onDirtyChange?: (dirty: boolean) => void
): void {
  const callbackRef = useRef(onDirtyChange);
  callbackRef.current = onDirtyChange;
  const reportedRef = useRef(false);
  useEffect(() => {
    if (reportedRef.current !== dirty) {
      reportedRef.current = dirty;
      callbackRef.current?.(dirty);
    }
  }, [dirty]);
  useEffect(
    () => () => {
      if (reportedRef.current) {
        reportedRef.current = false;
        callbackRef.current?.(false);
      }
    },
    []
  );
}

/** The first leaf path in an RHF errors tree (`translations.0.name`), or null. */
function firstErrorPath(errors: Record<string, unknown>): string | null {
  for (const [key, value] of Object.entries(errors)) {
    if (!value || typeof value !== "object") continue;
    const record = value as Record<string, unknown>;
    if (key !== "root" && typeof record.message === "string") return key;
    const nested = firstErrorPath(record);
    if (nested) return `${key}.${nested}`;
  }
  return null;
}

function Accordion({
  title,
  open,
  onToggle,
  children,
}: {
  title: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-stone-200 dark:border-white/10">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-3 text-start text-sm font-medium text-stone-800 transition hover:bg-stone-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500 motion-reduce:transition-none dark:text-stone-100 dark:hover:bg-white/5"
      >
        {title}
        <ChevronDown
          size={18}
          aria-hidden="true"
          className={cn(
            "shrink-0 text-stone-400 transition-transform motion-reduce:transform-none motion-reduce:transition-none dark:text-stone-500",
            open && "rotate-180"
          )}
        />
      </button>
      {open && <div className="space-y-3 border-t border-stone-200 p-3 dark:border-white/10">{children}</div>}
    </div>
  );
}

interface ItemFormFieldsProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  control: Control<any>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  setValue: UseFormSetValue<any>;
  isEdit: boolean;
  initialPath: string;
  imageValue: unknown;
  progress: UploadProgress | null;
  onCancelUpload: () => void;
  translationsOpen: boolean;
  onToggleTranslations: () => void;
  /** Station routing (edit only), rendered inside «تنظیمات بیشتر». */
  settingsExtra?: ReactNode;
}

function ItemFormFields({
  control,
  setValue,
  isEdit,
  initialPath,
  imageValue,
  progress,
  onCancelUpload,
  translationsOpen,
  onToggleTranslations,
  settingsExtra,
}: ItemFormFieldsProps) {
  // Languages/default come from the stored menu (EditItemForm pattern): the
  // translations editor must offer exactly the menu's enabled languages.
  const menuLanguages = useAppSelector(
    (state) => state.menu.menu?.languages ?? [DEFAULT_MENU_LANGUAGE]
  );
  const menuDefaultLanguage = useAppSelector(
    (state) => state.menu.menu?.defaultLanguage ?? DEFAULT_MENU_LANGUAGE
  );
  const sourceName = useWatch({ control, name: "name" });
  const sourceDescription = useWatch({ control, name: "description" });
  const [settingsOpen, setSettingsOpen] = useState(false);

  // A File is by definition a replacement; a path string only when it differs
  // from the stored one. Cancelling puts the stored path (or empty) back.
  const isReplacement =
    imageValue instanceof File ||
    (typeof imageValue === "string" &&
      imageValue !== "" &&
      imageValue !== initialPath);

  return (
    <div className="space-y-4">
      <InputField
        control={control}
        name="name"
        label="نام آیتم"
        placeholder="مثلاً پیتزا پپرونی"
        requirement="required"
      />
      <PriceField
        control={control}
        name="price"
        id="item-editor-price"
        label="قیمت (تومان)"
        requirement="required"
      />
      <div className="flex min-h-11 items-center">
        <CheckBoxField
          control={control}
          name="available"
          label="موجود در منو"
        />
      </div>
      <InputField
        control={control}
        name="description"
        label="توضیحات"
        placeholder="توضیح کوتاهی درباره مواد و طعم آیتم"
        requirement="optional"
      />

      <div className="space-y-2">
        {isReplacement ? (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 dark:bg-amber-500/15">
            <p className="min-w-0 flex-1 text-sm text-amber-800 dark:text-amber-300">
              تصویر جایگزین — هنوز ذخیره نشده
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                // Verbatim, "" included: writing `undefined` over the ""
                // default would leave the form dirty after a cancel that
                // changed nothing.
                setValue("image", initialPath, {
                  shouldDirty: true,
                  shouldValidate: true,
                })
              }
              className="min-h-11 shrink-0"
            >
              لغو جایگزینی
            </Button>
          </div>
        ) : (
          <p className="text-xs text-stone-500 dark:text-stone-400">
            {initialPath ? "تصویر فعلی" : "بدون تصویر"}
          </p>
        )}
        <FileUploadField
          control={control}
          name="image"
          label="تصویر آیتم"
          requirement={isEdit ? "optional" : "required"}
          progress={progress}
          processing={progress?.percent === 100}
          onCancel={onCancelUpload}
          allowGallery
          existingUrl={initialPath ? getUploadUrl(initialPath) : undefined}
        />
      </div>

      <Accordion
        title="ترجمه‌ها"
        open={translationsOpen}
        onToggle={onToggleTranslations}
      >
        <TranslationsEditor
          control={control}
          name="translations"
          languages={menuLanguages}
          defaultLanguage={menuDefaultLanguage}
          fields={["name", "description"]}
          nameLabel="نام آیتم"
          descriptionLabel="توضیحات آیتم"
          setValue={setValue}
          sourceName={typeof sourceName === "string" ? sourceName : undefined}
          sourceDescription={
            typeof sourceDescription === "string" ? sourceDescription : undefined
          }
        />
      </Accordion>

      {settingsExtra && (
        <Accordion
          title="تنظیمات بیشتر"
          open={settingsOpen}
          onToggle={() => setSettingsOpen((open) => !open)}
        >
          {settingsExtra}
        </Accordion>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------- page */

export function ItemEditor({
  categoryName,
  initial,
  categoryId,
  onClose,
  onSaved,
  onDirtyChange,
}: ItemEditorProps) {
  const editInitial = initial?.id ? { ...initial, id: initial.id } : null;
  if (editInitial) {
    return (
      <EditItemEditor
        categoryName={categoryName}
        initial={editInitial}
        onClose={onClose}
        onSaved={onSaved}
        onDirtyChange={onDirtyChange}
      />
    );
  }
  return (
    <CreateItemEditor
      categoryName={categoryName}
      categoryId={categoryId ?? ""}
      onClose={onClose}
      onSaved={onSaved}
      onDirtyChange={onDirtyChange}
    />
  );
}

interface EditorChromeProps {
  title: string;
  categoryName: string;
  formId: string;
  dirty: boolean;
  saving: boolean;
  formError: string | null;
  confirmLeave: boolean;
  onBack: () => void;
  onConfirmLeave: () => void;
  onCancelLeave: () => void;
  children: ReactNode;
}

/** The shell + dirty-guarded back + footer shared by both modes. */
function EditorChrome({
  title,
  categoryName,
  formId,
  dirty,
  saving,
  formError,
  confirmLeave,
  onBack,
  onConfirmLeave,
  onCancelLeave,
  children,
}: EditorChromeProps) {
  return (
    <>
      <ConfirmDialog
        isOpen={confirmLeave}
        title="تغییرات ذخیره‌نشده"
        description="تغییرات شما هنوز ذخیره نشده است"
        confirmText="بدون ذخیره خارج شو"
        cancelText="به ویرایش برگرد"
        tone="default"
        onConfirm={onConfirmLeave}
        onCancel={onCancelLeave}
      />
      <MenuEditorShell
        title={title}
        breadcrumb={categoryName}
        onBack={onBack}
        footer={
          <div className="space-y-2">
            {formError && (
              <p role="alert" className="text-sm text-red-500">
                {formError}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <p className="min-w-0 basis-full text-xs text-stone-500 dark:text-stone-400 sm:basis-auto sm:flex-1">
                {dirty
                  ? "تغییرات شما هنوز ذخیره نشده است"
                  : "تغییری برای ذخیره نیست"}
              </p>
              <Button
                type="submit"
                form={formId}
                disabled={saving}
                className="min-h-12 flex-1"
              >
                {saving ? "در حال ذخیره…" : "ذخیرهٔ آیتم"}
              </Button>
            </div>
          </div>
        }
      >
        {children}
      </MenuEditorShell>
    </>
  );
}

/* ------------------------------------------------------------------- modes */

interface ModeProps {
  categoryName: string;
  onClose: () => void;
  onSaved: (createdId?: string) => void;
  onDirtyChange?: (dirty: boolean) => void;
}

function CreateItemEditor({
  categoryName,
  categoryId,
  onClose,
  onSaved,
  onDirtyChange,
}: ModeProps & { categoryId: string }) {
  const dispatch = useAppDispatch();
  const pending = useAppSelector((state) => state.menu.pending);
  const menu = useAppSelector((state) => state.menu.menu);
  const formId = useId().replace(/:/g, "");
  const [progress, setProgress] = useState<UploadProgress | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [translationsOpen, setTranslationsOpen] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const controllerRef = useRef<AbortController | null>(null);
  // The id set known before the create, from the menu as it stands when the
  // save starts — how the created row's id is recovered (editor-draft).
  const menuRef = useRef(menu);
  useEffect(() => {
    menuRef.current = menu;
  }, [menu]);

  const form = useForm<cerateItemInput, unknown, cerateItemValues>({
    resolver: zodResolver(cerateItemSchema),
    defaultValues: { categoryId, available: true },
    mode: "onChange",
  });
  const watchedImage = useWatch({ control: form.control, name: "image" });
  const dirty = form.formState.isDirty;
  useReportDirty(dirty, onDirtyChange);
  useEffect(() => {
    if (form.formState.isValid) setFormError(null);
  }, [form.formState.isValid]);

  const handleInvalid = (errors: FieldErrors<cerateItemInput>) => {
    setFormError(FORM_ERROR);
    if (errors.translations) setTranslationsOpen(true);
    const path = firstErrorPath(errors as Record<string, unknown>);
    if (path) {
      requestAnimationFrame(() =>
        form.setFocus(path as Path<cerateItemInput>)
      );
    }
  };

  const handleSubmit = async (data: cerateItemValues) => {
    setFormError(null);
    const knownIds = collectMenuIds(menuRef.current);
    const controller = new AbortController();
    controllerRef.current = controller;
    try {
      const res = await dispatch(
        createItem({ body: data, onProgress: setProgress, signal: controller.signal })
      ).unwrap();
      const createdId = captureNewId(knownIds, res.data);
      notifySuccess(res.message, "آیتم ذخیره شد");
      onSaved(createdId);
    } catch (err) {
      if (controller.signal.aborted) return;
      applyFieldErrors(err, form);
      notifyError(err);
    } finally {
      setProgress(null);
      controllerRef.current = null;
    }
  };

  const saving = pending || form.formState.isSubmitting;

  return (
    <EditorChrome
      title="افزودن آیتم جدید"
      categoryName={categoryName}
      formId={formId}
      dirty={dirty}
      saving={saving}
      formError={formError}
      confirmLeave={confirmLeave}
      onBack={() => (dirty ? setConfirmLeave(true) : onClose())}
      onConfirmLeave={() => {
        setConfirmLeave(false);
        onClose();
      }}
      onCancelLeave={() => setConfirmLeave(false)}
    >
      <form
        id={formId}
        onSubmit={form.handleSubmit(handleSubmit, handleInvalid)}
      >
        <ItemFormFields
          control={form.control}
          setValue={form.setValue}
          isEdit={false}
          initialPath=""
          imageValue={watchedImage}
          progress={progress}
          onCancelUpload={() => {
            controllerRef.current?.abort();
            setProgress(null);
          }}
          translationsOpen={translationsOpen}
          onToggleTranslations={() => setTranslationsOpen((open) => !open)}
        />
      </form>
    </EditorChrome>
  );
}

function EditItemEditor({
  categoryName,
  initial,
  onClose,
  onSaved,
  onDirtyChange,
}: ModeProps & { initial: ItemRow & { id: string } }) {
  const dispatch = useAppDispatch();
  const pending = useAppSelector((state) => state.menu.pending);
  const stations = useAppSelector((state) => state.station.items);
  const formId = useId().replace(/:/g, "");
  const [progress, setProgress] = useState<UploadProgress | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [stationNotice, setStationNotice] = useState<string | null>(null);
  const [translationsOpen, setTranslationsOpen] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  // Station routing is a separate `/station/assign` write (EditItemForm):
  // "" leaves it untouched, UNROUTED clears it, otherwise a station id.
  const [stationChoice, setStationChoice] = useState("");
  const controllerRef = useRef<AbortController | null>(null);

  const initialPath =
    typeof initial.image === "string" ? initial.image : "";

  const form = useForm<updateItemInput, unknown, updateItemValues>({
    resolver: zodResolver(updateItemSchema),
    defaultValues: {
      itemId: initial.id,
      name: initial.name,
      description: initial.description,
      price: initial.price,
      available: initial.available,
      image: initialPath,
      translations: (initial.translations ?? []).map((t) => ({
        lang: t.lang,
        name: t.name ?? "",
        description: t.description ?? "",
      })),
    },
    mode: "onChange",
  });
  const watchedImage = useWatch({ control: form.control, name: "image" });
  // A station pick is unsaved work too: leaving must ask even when the
  // item fields themselves are untouched.
  const dirty = form.formState.isDirty || stationChoice !== "";
  useReportDirty(dirty, onDirtyChange);
  useEffect(() => {
    if (form.formState.isValid) setFormError(null);
  }, [form.formState.isValid]);

  useEffect(() => {
    void dispatch(getStations({ limit: 100, isActive: true }))
      .unwrap()
      .catch(() => {});
  }, [dispatch]);

  const handleInvalid = (errors: FieldErrors<updateItemInput>) => {
    setFormError(FORM_ERROR);
    if (errors.translations) setTranslationsOpen(true);
    const path = firstErrorPath(errors as Record<string, unknown>);
    if (path) {
      requestAnimationFrame(() =>
        form.setFocus(path as Path<updateItemInput>)
      );
    }
  };

  const handleSubmit = async (data: updateItemValues) => {
    setFormError(null);
    setStationNotice(null);
    const controller = new AbortController();
    controllerRef.current = controller;
    try {
      // `image` travels only when it changed (EditItemForm): a new File
      // uploads, a different gallery path re-points; the stored path (or a
      // cleared field) is dropped so the backend keeps the current file.
      const body: updateItemValues = { ...data };
      if (
        !(body.image instanceof File) &&
        (typeof body.image !== "string" ||
          body.image === "" ||
          body.image === initialPath)
      ) {
        delete body.image;
      }
      const res = await dispatch(
        updateItem({
          body,
          onProgress: setProgress,
          signal: controller.signal,
        })
      ).unwrap();
      if (stationChoice) {
        try {
          await dispatch(
            assignItemStation({
              itemId: initial.id,
              stationId:
                stationChoice === UNROUTED_STATION ? null : stationChoice,
            })
          ).unwrap();
        } catch (stationErr) {
          // The item itself is already saved; only the routing failed. Keep
          // the editor open so the pick can be retried without losing it.
          setStationNotice("آیتم ذخیره شد اما اتصال ایستگاه ناموفق بود");
          notifyError(stationErr);
          return;
        }
      }
      notifySuccess(res.message, "آیتم ذخیره شد");
      onSaved();
    } catch (err) {
      if (controller.signal.aborted) return;
      applyFieldErrors(err, form);
      notifyError(err);
    } finally {
      setProgress(null);
      controllerRef.current = null;
    }
  };

  const saving = pending || form.formState.isSubmitting;
  const stationSelectId = `${formId}-station`;

  return (
    <EditorChrome
      title="ویرایش آیتم"
      categoryName={categoryName}
      formId={formId}
      dirty={dirty}
      saving={saving}
      formError={formError}
      confirmLeave={confirmLeave}
      onBack={() => (dirty ? setConfirmLeave(true) : onClose())}
      onConfirmLeave={() => {
        setConfirmLeave(false);
        onClose();
      }}
      onCancelLeave={() => setConfirmLeave(false)}
    >
      <form
        id={formId}
        onSubmit={form.handleSubmit(handleSubmit, handleInvalid)}
      >
        <ItemFormFields
          control={form.control}
          setValue={form.setValue}
          isEdit
          initialPath={initialPath}
          imageValue={watchedImage}
          progress={progress}
          onCancelUpload={() => {
            controllerRef.current?.abort();
            setProgress(null);
          }}
          translationsOpen={translationsOpen}
          onToggleTranslations={() => setTranslationsOpen((open) => !open)}
          settingsExtra={
            <div className="flex flex-col space-y-1">
              <label
                htmlFor={stationSelectId}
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
                  id={stationSelectId}
                  value={stationChoice}
                  onChange={(event) => setStationChoice(event.target.value)}
                  className="min-h-11 w-full cursor-pointer appearance-none rounded-xl border border-stone-300 bg-white py-2 pe-8 ps-3 text-sm text-stone-900 transition focus:outline-none focus:ring-2 focus:ring-ember-500 motion-reduce:transition-none dark:border-white/10 dark:bg-night-800 dark:text-stone-100"
                >
                  <option value="">بدون تغییر</option>
                  <option value={UNROUTED_STATION}>
                    بدون ایستگاه (حذف اتصال)
                  </option>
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
              {stationNotice && (
                <p
                  role="alert"
                  className="text-sm text-red-600 dark:text-red-400"
                >
                  {stationNotice}
                </p>
              )}
            </div>
          }
        />
      </form>
    </EditorChrome>
  );
}
