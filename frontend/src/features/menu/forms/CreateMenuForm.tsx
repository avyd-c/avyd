"use client";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useEffect, useState, type ReactNode } from "react";
import { InputField } from "@/components/forms/fields/InputField";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  ArrowLeft,
  ChevronDown,
  FileText,
  Globe,
  ImagePlus,
  Languages,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { FileUploadField } from "@/components/forms/fields/FileUploadField";
import { SelectInput } from "@/components/forms/fields/SelectField";
import { MultiSelectInput } from "@/components/forms/fields/MultiSelectInput";
import { TranslationsEditor } from "@/components/menus/TranslationsEditor";
import { createMenu, updateMenu } from "@/store/menu/action";
import { notifySuccess, notifyError } from "@/libs/toast";
import { cn } from "@/libs/utils";
import { formatNumber } from "@/libs/price";
import {
  applyFieldErrors,
  getPlanLimitRequiredPlan,
  type PlanKey,
} from "@/libs/api-errors";
import PlanUpgradePrompt from "@/components/subscription/PlanUpgradePrompt";
import { getUploadUrl } from "@/libs/menu-image";
import { slugify, generateShortSlug } from "@/features/menu/themes";
import {
  slugSchema,
  descriptionSchema,
  menuLanguagesSchema,
  menuLangSchema,
  menuTranslationSchema,
  galleryImageSchema,
} from "../schemas";
import { MENU_LANGUAGES, DEFAULT_MENU_LANGUAGE } from "../languages";

const menuStepSchema = z.object({
  name: z.string().min(2, "نام منو حداقل ۲ کاراکتر باشد").max(80),
  image: galleryImageSchema("تصویر منو الزامی است").optional(),
  slug: slugSchema.optional(),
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

/**
 * One collapsible block of the step-1 form.
 *
 * The header is a 44px target; while the section is closed its summary line
 * says what is inside (the menu name, the language list, the translation
 * count), so collapsing never hides *what* was hidden, only the controls.
 */
function MenuFormSection({
  icon: Icon,
  title,
  description,
  summary,
  defaultOpen = true,
  children,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  summary?: string;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <Card padded={false} className="min-w-0 overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex min-h-11 w-full cursor-pointer items-center gap-3 p-4 text-start transition-colors hover:bg-stone-50 motion-reduce:transition-none dark:hover:bg-white/5"
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-ember-100 text-ember-700 dark:bg-ember-500/15 dark:text-ember-100">
          <Icon size={18} aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-stone-900 dark:text-stone-100">
            {title}
          </span>
          <span className="mt-0.5 block truncate text-xs text-stone-500 dark:text-stone-400">
            {description}
          </span>
          {!open && summary && (
            <span className="mt-1 block truncate text-xs text-ember-700 dark:text-ember-200">
              {summary}
            </span>
          )}
        </span>
        <ChevronDown
          size={16}
          aria-hidden="true"
          className={cn(
            "shrink-0 text-stone-400 transition-transform motion-reduce:transition-none",
            open && "rotate-180"
          )}
        />
      </button>
      {open && (
        <div className="space-y-4 border-t border-stone-200 p-4 dark:border-white/10">
          {children}
        </div>
      )}
    </Card>
  );
}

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
  const [planLimit, setPlanLimit] = useState<PlanKey | null | undefined>(
    undefined,
  );

  const form = useForm<menuStepInput, unknown, menuStepValues>({
    resolver: zodResolver(menuStepSchema),
    defaultValues: {
      name: menu?.name ?? "",
      slug: menu?.slug ?? "",
      description: menu?.description ?? "",
      languages: menu?.languages ?? [DEFAULT_MENU_LANGUAGE],
      defaultLanguage: menu?.defaultLanguage ?? DEFAULT_MENU_LANGUAGE,
      translations: menu?.translations ?? [],
    },
    mode: "onChange",
  });

  const watchedLanguages = form.watch("languages") ?? [DEFAULT_MENU_LANGUAGE];
  const watchedDefault = form.watch("defaultLanguage") ?? DEFAULT_MENU_LANGUAGE;

  // Summary-only values. `useWatch` rather than `form.watch` in render: the
  // latter re-renders the whole form on every keystroke in the name box.
  const watchedName = useWatch({ control: form.control, name: "name" });
  const watchedDescription = useWatch({
    control: form.control,
    name: "description",
  });
  const watchedSlug = useWatch({ control: form.control, name: "slug" });
  const watchedImage = useWatch({ control: form.control, name: "image" });
  const watchedTranslations =
    useWatch({ control: form.control, name: "translations" }) ?? [];

  const languageLabels = watchedLanguages
    .map((code) => MENU_LANGUAGES.find((l) => l.code === code)?.label ?? code)
    .join("، ");
  const defaultLanguageLabel =
    MENU_LANGUAGES.find((l) => l.code === watchedDefault)?.label ??
    watchedDefault;
  const filledTranslations = watchedTranslations.filter(
    (entry) =>
      (entry.name ?? "").trim() !== "" ||
      (entry.description ?? "").trim() !== ""
  ).length;
  const imageSummary =
    watchedImage instanceof File
      ? watchedImage.name
      : typeof watchedImage === "string" && watchedImage !== ""
        ? "تصویر انتخاب‌شده"
        : menu?.image
          ? "تصویر فعلی منو"
          : "بدون تصویر";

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
        <h2 className="text-xl font-bold text-stone-900 dark:text-stone-100 md:text-2xl">
          اطلاعات منو
        </h2>
        <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
          نام، تصویر، زبان و ترجمه‌های منو را کامل کنید؛ در مرحله بعد ظاهر و
          سپس دسته‌ها و آیتم‌ها را می‌سازید.
        </p>
      </div>

      <form
        onSubmit={form.handleSubmit(onSubmit, onInvalid)}
        className="space-y-4"
      >
        <MenuFormSection
          icon={FileText}
          title="اطلاعات پایه"
          description="نام و توضیحاتی که مشتری در منو و لینک عمومی می‌بیند."
          summary={watchedName ? `نام: ${watchedName}` : "نام و توضیح منو"}
        >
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
        </MenuFormSection>

        <MenuFormSection
          icon={ImagePlus}
          title="تصویر منو"
          description="کاور منو در لیست منوها و بالای صفحه عمومی."
          summary={imageSummary}
        >
          <FileUploadField
            control={form.control}
            name="image"
            label="تصویر منو"
            requirement="required"
            allowGallery
            existingUrl={menu?.image ? getUploadUrl(menu.image) : undefined}
          />
        </MenuFormSection>

        <MenuFormSection
          icon={Globe}
          title="زبان و نشانی"
          description="زبان‌های منو، زبان پیش‌فرض و آدرس اینترنتی آن."
          summary={`${languageLabels} • پیش‌فرض: ${defaultLanguageLabel}${
            watchedSlug ? ` • ${watchedSlug}` : ""
          }`}
        >
          <div>
            <InputField
              control={form.control}
              name="slug"
              placeholder="مثلاً lunch-menu"
              label="نشانی اینترنتی"
              requirement="optional"
              dir="ltr"
            />
            <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
              <p className="min-w-0 flex-1 text-xs text-stone-500 dark:text-stone-400">
                منوی شما در آدرس <span dir="ltr">/menu/…</span> منتشر می‌شود.
                اگر خالی بماند، سیستم یک نشانی کوتاه و یکتا می‌سازد.
              </p>
              <button
                type="button"
                onClick={suggestSlug}
                className="min-h-11 shrink-0 cursor-pointer px-1 text-xs text-ember-600 transition hover:text-ember-700 motion-reduce:transition-none dark:text-ember-200 dark:hover:text-ember-100"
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
        </MenuFormSection>

        <MenuFormSection
          icon={Languages}
          title="ترجمه‌ها"
          description="برای هر زبان فعال، نام و توضیح منو را ترجمه کنید."
          summary={
            filledTranslations > 0
              ? `${formatNumber(filledTranslations)} ترجمه ثبت شده`
              : "بدون ترجمه"
          }
          defaultOpen={watchedLanguages.length > 1}
        >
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
        </MenuFormSection>

        {formError && (
          <p role="alert" className="text-red-500 text-sm">
            {formError}
          </p>
        )}

        <div>
          <Button
            type="submit"
            disabled={pending || form.formState.isSubmitting}
            className="min-h-11 w-full motion-reduce:transition-none sm:w-auto"
          >
            <ArrowLeft size={18} className="me-1" />
            {pending || form.formState.isSubmitting
              ? "لطفا صبر کنید..."
              : "ادامه"}
          </Button>
        </div>
      </form>
    </div>
  );
}
