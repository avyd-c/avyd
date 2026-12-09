"use client";
import { useEffect, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { updateCategoryInput, updateCategorySchema, updateCategoryValues } from "../schemas";
import { InputField } from "@/components/forms/fields/InputField";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { FileUploadField } from "@/components/forms/fields/FileUploadField";
import { TranslationsEditor } from "@/components/menus/TranslationsEditor";
import type { TranslationEntry } from "../languages";
import { DEFAULT_MENU_LANGUAGE } from "../languages";
import { updateCategory } from "@/store/menu/action";
import { notifySuccess, notifyError } from "@/libs/toast";
import { applyFieldErrors } from "@/libs/api-errors";
import { getUploadUrl } from "@/libs/menu-image";

/**
 * A rejected submit is otherwise a dead button: nothing is sent and the only
 * trace is a red line under whichever field failed, which the user may be
 * looking past. This says it happened, once, in Persian.
 */
const FORM_ERROR = "فرم کامل نیست. فیلدهای مشخص‌شده را بررسی کنید.";

export function EditCategoryForm({
  onClose,
  defaultValue,
  onSubmit: onSubmitProp,
}: {
  onClose: () => void;
  defaultValue: {
    categoryId: string;
    name: string;
    image: string;
    translations?: TranslationEntry[];
  };
  /**
   * Hand the validated values to someone else instead of sending them.
   *
   * The draft editor owns the menu: it opens this same modal to collect a
   * row's values and writes them into an unsaved draft, which its own single
   * save button later sends. With no `onSubmit` the form dispatches exactly as
   * it always has, which is what the creation wizard wants.
   */
  onSubmit?: (values: updateCategoryValues) => void | Promise<void>;
}) {
  const dispatch = useAppDispatch();
  const pending = useAppSelector((state) => state.menu.pending);
  const menuLanguages = useAppSelector(
    (state) => state.menu.menu?.languages ?? [DEFAULT_MENU_LANGUAGE]
  );
  const menuDefaultLanguage = useAppSelector(
    (state) => state.menu.menu?.defaultLanguage ?? DEFAULT_MENU_LANGUAGE
  );

  const [formError, setFormError] = useState<string | null>(null);

  const form = useForm<updateCategoryInput, unknown, updateCategoryValues>({
    resolver: zodResolver(updateCategorySchema),
    defaultValues: {
      name: defaultValue.name,
      categoryId: defaultValue.categoryId,
      translations: (defaultValue.translations ?? []).map((t) => ({
        lang: t.lang,
        name: t.name ?? "",
      })),
    },
    mode: "onChange",
  });

  // The auto-translate button translates from the category's own
  // default-language name, so it watches the field above the editor.
  const watchedName = useWatch({ control: form.control, name: "name" });

  // Drop the form-level message as soon as the form is valid again, so a
  // corrected field is visibly acknowledged instead of leaving stale warning.
  useEffect(() => {
    if (form.formState.isValid) setFormError(null);
  }, [form.formState.isValid]);

  const onInvalid = () => {
    setFormError(FORM_ERROR);
  };

  const onSubmit = async (data: updateCategoryValues) => {
    setFormError(null);
    if (onSubmitProp) {
      await onSubmitProp(data);
      onClose();
      return;
    }
    try {
      const res = await dispatch(updateCategory(data)).unwrap();
      notifySuccess(res.message, "دسته به‌روزرسانی شد");
      onClose();
    } catch (err) {
      applyFieldErrors(err, form);
      notifyError(err);
    }
  };

  return (
    <form onSubmit={form.handleSubmit(onSubmit, onInvalid)}>
      <div className="p-4 space-y-4">
        <InputField
          control={form.control}
          name="name"
          placeholder="مثلاً پیش‌غذا"
          label="نام دسته"
          requirement="required"
        />
        <FileUploadField
          control={form.control}
          name="image"
          label="تصویر دسته — بدون انتخاب، تصویر قبلی حفظ می‌شود"
          requirement="optional"
          allowGallery
          existingUrl={
            defaultValue?.image ? getUploadUrl(defaultValue?.image) : undefined
          }
        />
        <TranslationsEditor
          control={form.control}
          name="translations"
          languages={menuLanguages}
          defaultLanguage={menuDefaultLanguage}
          fields={["name"]}
          nameLabel="نام دسته"
          setValue={form.setValue}
          sourceName={watchedName}
        />
      </div>

      <div className="flex justify-end gap-2 border-t border-stone-200 dark:border-white/10 p-4 flex-wrap items-center">
        {formError && (
          <p role="alert" className="text-red-500 text-sm me-auto">
            {formError}
          </p>
        )}
        <button
          type="button"
          onClick={onClose}
          disabled={pending}
          className="px-4 py-2 text-sm rounded-xl bg-white dark:bg-night-800 border border-stone-300 dark:border-white/10 text-stone-700 dark:text-stone-200 hover:border-ember-500 cursor-pointer transition motion-reduce:transition-none disabled:opacity-50 disabled:cursor-not-allowed"
        >
          لغو
        </button>
        <button
          type="submit"
          disabled={pending || form.formState.isSubmitting}
          className="px-4 py-2 text-sm rounded-xl bg-ember-500 text-white hover:bg-ember-600 cursor-pointer transition motion-reduce:transition-none disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {pending || form.formState.isSubmitting
            ? "لطفا صبر کنید..."
            : "ذخیره"}
        </button>
      </div>
    </form>
  );
}
