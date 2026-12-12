"use client";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useEffect, useState } from "react";
import { InputField } from "@/components/forms/fields/InputField";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { ArrowLeft, ChevronDown, Settings2 } from "lucide-react";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { FileUploadField } from "@/components/forms/fields/FileUploadField";
import { ThemeSelectField } from "@/components/forms/fields/ThemeSelectField";
import { SelectInput } from "@/components/forms/fields/SelectField";
import { MultiSelectInput } from "@/components/forms/fields/MultiSelectInput";
import { TranslationsEditor } from "@/components/menus/TranslationsEditor";
import { createMenu, updateMenu } from "@/store/menu/action";
import { notifySuccess, notifyError } from "@/libs/toast";
import { cn } from "@/libs/utils";
import {
  applyFieldErrors,
  getPlanLimitRequiredPlan,
  type PlanKey,
} from "@/libs/api-errors";
import PlanUpgradePrompt from "@/components/subscription/PlanUpgradePrompt";
import { getUploadUrl } from "@/libs/menu-image";
import {
  slugify,
  generateShortSlug,
  normalizeMenuTheme,
} from "@/features/menu/themes";
import { slugSchema, themeSchema, descriptionSchema, menuLanguagesSchema, menuLangSchema, menuTranslationSchema, galleryImageSchema } from "../schemas";
import { MENU_LANGUAGES, DEFAULT_MENU_LANGUAGE } from "../languages";

const menuStepSchema = z.object({
  name: z.string().min(2, "نام منو حداقل ۲ کاراکتر باشد").max(80),
  image: galleryImageSchema("تصویر منو الزامی است").optional(),
  slug: slugSchema.optional(),
  theme: themeSchema.optional(),
  description: descriptionSchema.optional(),
  languages: menuLanguagesSchema,
  defaultLanguage: menuLangSchema.optional(),
  translations: z.array(menuTranslationSchema).max(8).optional().default([]),
});

type menuStepValues = z.infer<typeof menuStepSchema>;
type menuStepInput = z.input<typeof menuStepSchema>;

/**
 * A rejected submit is otherwise a dead button: nothing is sent and the only
 * trace is a red line under whichever field failed, which the owner may be
 * looking past. This says it happened, once, in Persian.
 */
const FORM_ERROR = "فرم کامل نیست. فیلدهای مشخص‌شده را بررسی کنید.";

export function CreateMenuForm({
  nextStep,
  onDirtyChange,
}: {
  nextStep: () => void;
  /**
   * Reports whether the step-1 form holds unsaved input, so the wizard page
   * can warn before leaving (issue #104). Optional: the form is also usable
   * without a leave guard.
   */
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const menu = useAppSelector((state) => state.menu.menu);
  const pending = useAppSelector((state) => state.menu.pending);
  const dispatch = useAppDispatch();

  const [formError, setFormError] = useState<string | null>(null);
  // Language, slug, translations and theme are real settings, but a first menu
  // only needs a name and a picture. Keeping them collapsed is what turns the
  // form from a settings page into a two-field start on a phone.
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [planLimit, setPlanLimit] = useState<PlanKey | null | undefined>(
    undefined,
  );

  const form = useForm<menuStepInput, unknown, menuStepValues>({
    resolver: zodResolver(menuStepSchema),
    defaultValues: {
      name: menu?.name ?? "",
      slug: menu?.slug ?? "",
      // `normalizeMenuTheme` — not a `=== "midnight" ? … : "classic"` test —
      // so a menu on any theme other than the default keeps the theme it has.
      theme: normalizeMenuTheme(menu?.theme),
      description: menu?.description ?? "",
      languages: menu?.languages ?? [DEFAULT_MENU_LANGUAGE],
      defaultLanguage: menu?.defaultLanguage ?? DEFAULT_MENU_LANGUAGE,
      translations: menu?.translations ?? [],
    },
    mode: "onChange",
  });

  const watchedLanguages = form.watch("languages") ?? [DEFAULT_MENU_LANGUAGE];
  const watchedDefault = form.watch("defaultLanguage") ?? DEFAULT_MENU_LANGUAGE;

  // The auto-translate buttons translate from the menu's own
  // default-language text. `useWatch` rather than `form.watch` in render: the
  // latter re-renders the whole form on every keystroke in the name box.
  const watchedName = useWatch({ control: form.control, name: "name" });
  const watchedDescription = useWatch({
    control: form.control,
    name: "description",
  });

  // Drop the form-level message as soon as the form is valid again, so a
  // corrected field is visibly acknowledged instead of leaving stale warning.
  useEffect(() => {
    if (form.formState.isValid) setFormError(null);
  }, [form.formState.isValid]);

  // Tell the wizard page whether leaving now would discard typed input.
  const isDirty = form.formState.isDirty;
  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);
  // The form unmounts between steps: the page-level flag must not stay true
  // after there is no form left to be dirty.
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);

  // Smart default: the default language has to be one of the enabled languages,
  // or the payload silently swaps it for the first one at submit time and the
  // select goes on showing a choice the owner never made. Re-pick the first
  // enabled language as soon as the current default is removed.
  useEffect(() => {
    if (!watchedLanguages.includes(watchedDefault)) {
      form.setValue("defaultLanguage", watchedLanguages[0]);
    }
  }, [watchedLanguages, watchedDefault, form]);

  useEffect(() => {
    if (menu?.name) form.setValue("name", menu.name);
    if (menu?.slug) form.setValue("slug", menu.slug);
    if (menu?.theme) form.setValue("theme", normalizeMenuTheme(menu.theme));
    if (menu?.description) form.setValue("description", menu.description);
    if (menu?.languages) form.setValue("languages", menu.languages);
    if (menu?.defaultLanguage)
      form.setValue("defaultLanguage", menu.defaultLanguage);
    if (menu?.translations) form.setValue("translations", menu.translations);
  }, [menu, form]);

  const suggestSlug = () => {
    const name = form.getValues("name");
    const suggestion = slugify(name || "menu");
    // Persian names slugify to nothing — fall back to a short auto slug.
    form.setValue(
      "slug",
      suggestion.length >= 3 ? suggestion : generateShortSlug(),
      { shouldValidate: true }
    );
  };

  const onInvalid = () => {
    setFormError(FORM_ERROR);
  };

  const onSubmit = async (data: menuStepValues) => {
    setFormError(null);
    setPlanLimit(undefined);
    // Empty slug → let the server generate one; don't send blank strings.
    const languages =
      data.languages && data.languages.length > 0
        ? data.languages
        : [DEFAULT_MENU_LANGUAGE];
    const defaultLanguage = languages.includes(data.defaultLanguage ?? "")
      ? (data.defaultLanguage as string)
      : languages[0];
    const payload = {
      ...data,
      slug: data.slug?.trim() ? data.slug.trim().toLowerCase() : undefined,
      description: data.description?.trim() ? data.description.trim() : undefined,
      languages,
      defaultLanguage,
    };
    if (menu?.id) {
      try {
        const res = await dispatch(
          updateMenu({ ...payload, id: menu.id })
        ).unwrap();
        notifySuccess(res.message, "منو به‌روزرسانی شد");
        nextStep();
      } catch (err) {
        applyFieldErrors(err, form);
        notifyError(err);
      }
    } else {
      if (!data.image) {
        // One inline error, under the field it belongs to. The toast that used
        // to accompany it repeated a message the form was already showing.
        form.setError("image", { message: "تصویر منو الزامی است" });
        return;
      }
      try {
        const res = await dispatch(
          createMenu({ ...payload, name: data.name, image: data.image })
        ).unwrap();
        notifySuccess(res.message, "منو ساخته شد");
        nextStep();
      } catch (err) {
        const requiredPlan = getPlanLimitRequiredPlan(err);
        if (requiredPlan !== undefined) {
          setPlanLimit(requiredPlan);
          return;
        }
        applyFieldErrors(err, form);
        notifyError(err);
      }
    }
  };

  return (
    <div className="space-y-4">
      {planLimit !== undefined && (
        <PlanUpgradePrompt
          title="سقف پلن برای ایجاد منو"
          description="ساخت منوی جدید با پلن فعلی امکان‌پذیر نیست."
          href="/dashboard/settings/billing"
          requiredPlan={planLimit}
        />
      )}
      <div>
        <h1 className="text-2xl md:text-3xl font-bold text-stone-900 dark:text-stone-100">
          ساخت منوی جدید
        </h1>
        <p className="text-stone-500 dark:text-stone-400 mt-1 text-sm">
          ابتدا نام و تصویر منو را وارد کنید، سپس دسته‌بندی و آیتم‌ها را اضافه
          کنید.
        </p>
      </div>

      <form
        onSubmit={form.handleSubmit(onSubmit, onInvalid)}
        className="space-y-4"
      >
        <Card className="p-4 sm:p-5 space-y-4">
          <InputField
            control={form.control}
            name="name"
            placeholder="مثلاً منوی ناهار"
            label="نام منو"
            requirement="required"
          />
          <InputField
            control={form.control}
            name="description"
            placeholder="توضیح کوتاهی درباره منو"
            label="توضیحات"
            requirement="optional"
          />
          <FileUploadField
            control={form.control}
            name="image"
            label="تصویر منو"
            requirement="required"
            allowGallery
            existingUrl={menu?.image ? getUploadUrl(menu.image) : undefined}
          />

          <button
            type="button"
            onClick={() => setShowAdvanced((value) => !value)}
            aria-expanded={showAdvanced}
            className="w-full flex items-center gap-2 rounded-xl border border-stone-200 dark:border-white/10 bg-stone-50 dark:bg-white/5 px-3 py-2.5 text-sm text-stone-700 dark:text-stone-200 transition motion-reduce:transition-none hover:border-ember-500 cursor-pointer"
          >
            <Settings2 size={16} className="shrink-0 text-stone-500 dark:text-stone-400" />
            <span className="flex-1 text-start">
              تنظیمات پیشرفته
              <span className="block text-xs font-normal text-stone-500 dark:text-stone-400">
                زبان، نشانی اینترنتی و قالب
              </span>
            </span>
            <ChevronDown
              size={16}
              className={cn(
                "shrink-0 text-stone-400 transition-transform motion-reduce:transition-none",
                showAdvanced && "rotate-180"
              )}
            />
          </button>

          {showAdvanced && (
            <div className="space-y-4 rounded-xl border border-stone-200 dark:border-white/10 p-3 sm:p-4">
              <div>
                <InputField
                  control={form.control}
                  name="slug"
                  placeholder="مثلاً lunch-menu"
                  label="نشانی اینترنتی"
                  requirement="optional"
                  dir="ltr"
                />
                <div className="flex items-center justify-between gap-2 flex-wrap mt-1">
                  <p className="text-xs text-stone-500 dark:text-stone-400 min-w-0 flex-1">
                    منوی شما در آدرس <span dir="ltr">/menu/…</span> منتشر
                    می‌شود. اگر خالی بماند، سیستم یک نشانی کوتاه و یکتا
                    می‌سازد.
                  </p>
                  <button
                    type="button"
                    onClick={suggestSlug}
                    className="text-xs text-ember-600 dark:text-ember-200 hover:text-ember-700 dark:hover:text-ember-100 transition motion-reduce:transition-none cursor-pointer shrink-0"
                  >
                    پیشنهاد خودکار
                  </button>
                </div>
              </div>
              <MultiSelectInput
                control={form.control}
                name="languages"
                label="زبان‌های منو"
                placeholder="انتخاب زبان‌ها"
                options={MENU_LANGUAGES.map((l) => ({
                  value: l.code,
                  label: l.label,
                }))}
              />
              <SelectInput
                control={form.control}
                name="defaultLanguage"
                label="زبان پیش‌فرض"
                placeholder="انتخاب زبان پیش‌فرض"
                options={watchedLanguages.map((code) => ({
                  value: code,
                  label:
                    MENU_LANGUAGES.find((l) => l.code === code)?.label ?? code,
                }))}
              />
              <TranslationsEditor
                control={form.control}
                name="translations"
                languages={watchedLanguages}
                defaultLanguage={watchedDefault}
                fields={["name", "description"]}
                nameLabel="نام منو"
                descriptionLabel="توضیحات منو"
                setValue={form.setValue}
                sourceName={watchedName}
                sourceDescription={watchedDescription}
              />
              <ThemeSelectField control={form.control} name="theme" />
            </div>
          )}
        </Card>

        {formError && (
          <p role="alert" className="text-red-500 text-sm">
            {formError}
          </p>
        )}

        <div>
          <Button
            type="submit"
            disabled={pending || form.formState.isSubmitting}
            className="motion-reduce:transition-none"
          >
            <ArrowLeft size={18} />
            {pending || form.formState.isSubmitting
              ? "لطفا صبر کنید..."
              : "ادامه"}
          </Button>
        </div>
      </form>
    </div>
  );
}
