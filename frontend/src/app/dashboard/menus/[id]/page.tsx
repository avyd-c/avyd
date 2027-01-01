"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { ArrowRight, Copy, ExternalLink, QrCode, Sparkles } from "lucide-react";
import ConfirmDialog from "@/components/ConfirmDialog";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { Badge } from "@/components/Badge";
import { ErrorState, StaleNotice } from "@/components/ErrorState";
import {
  classifyLoad,
  loadErrorMessage,
} from "@/features/dashboard/load-state";
import { InputField } from "@/components/forms/fields/InputField";
import { FileUploadField } from "@/components/forms/fields/FileUploadField";
import {
  AccentSelectField,
  CardStyleSelectField,
} from "@/components/menus/appearance/AppearanceFields";
import { ThemeGallery } from "@/components/menus/appearance/ThemeGallery";
import { MenuAppearancePreview } from "@/components/menus/appearance/MenuAppearancePreview";
import { appearanceSummary } from "@/components/menus/appearance/appearance-state";
import AddEditCategoryModal from "@/components/menus/AddEditCategoryModal";
import { MenuContentList } from "@/components/menus/MenuContentList";
import { MenuEditorShell } from "@/components/menus/MenuEditorShell";
import { PublicLinkBox } from "@/components/menus/PublicLinkBox";
import { TranslationsEditor } from "@/components/menus/TranslationsEditor";
import { TranslateMenuCard } from "@/components/menus/TranslateMenuCard";
import { ItemEditor } from "@/features/menu/forms/ItemEditor";
import { RecipeForm } from "@/features/inventory/forms/RecipeForm";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  deleteCategory,
  deleteItem,
  deleteMenu,
  getMenu,
  updateMenu,
} from "@/store/menu/action";
import { clearMenu } from "@/store/menu/menuSlice";
import { getCurrentPlan } from "@/store/subscription/action";
import { featureGate, isFeatureAllowed } from "@/store/subscription/format";
import { notifySuccess, notifyError } from "@/libs/toast";
import { applyFieldErrors } from "@/libs/api-errors";
import { formatNumber } from "@/libs/price";
import { getPublicMenuUrl, getUploadUrl } from "@/libs/menu-image";
import {
  slugSchema,
  themeSchema,
  accentSchema,
  cardStyleSchema,
  descriptionSchema,
  menuLanguagesSchema,
  menuLangSchema,
  menuTranslationSchema,
  galleryImageSchema,
  type updateMenuValues,
} from "@/features/menu/schemas";
import {
  loadedCategoryToRow,
  type CategoryRow,
  type ItemRow,
  type LoadedMenu,
} from "@/features/menu/editor-draft";
import {
  generateShortSlug,
  normalizeMenuTheme,
} from "@/features/menu/themes";
import {
  MENU_APPEARANCE_AUTO,
  normalizeMenuAccent,
  normalizeMenuCardStyle,
} from "@/features/menu/appearance";
import {
  DEFAULT_MENU_LANGUAGE,
  MENU_LANGUAGES,
} from "@/features/menu/languages";
import {
  languageCoverage,
  translationEntryStatus,
} from "@/features/menu/editor-sections";
import {
  appearanceDirtyOf,
  canonicalLanguageOrder,
  languagesDirtyOf,
  settingsDirtyOf,
  snapshotValues,
  valuesEqual,
} from "@/features/menu/menu-editor-dirty";
import { orderingBadge } from "@/features/menu/ordering";
import { useUnsavedGuard } from "@/features/dashboard/use-unsaved-guard";
import { leaveDialogCopy } from "@/features/dashboard/unsaved-guard";

/* ------------------------------------------------------------- section forms */

const appearanceSchema = z.object({
  theme: themeSchema.optional(),
  accent: accentSchema,
  cardStyle: cardStyleSchema,
});
type AppearanceValues = z.infer<typeof appearanceSchema>;
type AppearanceInput = z.input<typeof appearanceSchema>;

const languagesSchema = z.object({
  languages: menuLanguagesSchema,
  defaultLanguage: menuLangSchema.optional(),
  translations: z.array(menuTranslationSchema).max(8).optional().default([]),
});
type LanguagesValues = z.infer<typeof languagesSchema>;
type LanguagesInput = z.input<typeof languagesSchema>;

const settingsSchema = z.object({
  name: z.string().min(2, "نام منو حداقل ۲ کاراکتر باشد").max(80),
  description: descriptionSchema.optional(),
  // "" means "keep the current slug" (the save omits it); anything else must
  // be a real slug.
  slug: z.union([z.literal(""), slugSchema]).optional(),
  image: galleryImageSchema("تصویر منو الزامی است").optional(),
});
type SettingsValues = z.infer<typeof settingsSchema>;
type SettingsInput = z.input<typeof settingsSchema>;

/**
 * A rejected section submit says so once, in Persian, instead of leaving a
 * dead button (the old header form's banner, per section now).
 */
const FORM_ERROR = "فرم کامل نیست. فیلدهای مشخص‌شده را بررسی کنید.";

const appearanceDefaults = (menu: LoadedMenu): AppearanceInput => ({
  theme: normalizeMenuTheme(menu.theme),
  // Raw overrides, not resolved values: `undefined` means "the theme decides".
  accent: normalizeMenuAccent(menu.accent) ?? undefined,
  cardStyle: normalizeMenuCardStyle(menu.cardStyle) ?? undefined,
});

const languagesDefaults = (menu: LoadedMenu): LanguagesInput => ({
  languages: menu.languages?.length ? menu.languages : [DEFAULT_MENU_LANGUAGE],
  defaultLanguage: menu.defaultLanguage || DEFAULT_MENU_LANGUAGE,
  translations: menu.translations ?? [],
});

const settingsDefaults = (menu: LoadedMenu): SettingsInput => ({
  name: menu.name,
  description: menu.description || undefined,
  // The slug box is a *new* slug draft: empty keeps the server slug, so the
  // current address is never seeded into an "edit" field.
  slug: "",
  image: undefined,
});

/**
 * The partial update DTOs below omit `translations` (appearance/settings):
 * the schema type carries that defaulted field as required, so the payload
 * is asserted at the dispatch site — the wire field is optional and echoing
 * stale rows back could overwrite a fresher copy (appearance-state pattern).
 */
const asUpdateMenuPayload = (
  payload: Record<string, unknown>
): updateMenuValues => payload as unknown as updateMenuValues;

/* --------------------------------------------------------------------- tabs */

const MENU_TABS = [
  { id: "content", label: "محتوا" },
  { id: "appearance", label: "ظاهر" },
  { id: "languages", label: "زبان‌ها" },
  { id: "settings", label: "تنظیمات" },
] as const;

type MenuTabId = (typeof MENU_TABS)[number]["id"];

const isMenuTabId = (value: string | null): value is MenuTabId =>
  MENU_TABS.some((tab) => tab.id === value);

/* ------------------------------------------------------------- save bar */

function SectionSaveBar({
  dirty,
  saving,
  saveLabel,
  onDiscard,
}: {
  dirty: boolean;
  saving: boolean;
  saveLabel: string;
  onDiscard: () => void;
}) {
  if (!dirty && !saving) return null;
  return (
    <div className="sticky bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-20 flex flex-wrap items-center gap-2 rounded-2xl border border-stone-200 bg-cream-50 p-3 shadow-sm dark:border-white/10 dark:bg-night-800 md:bottom-0">
      <Badge tone="warning">تغییرات ذخیره‌نشده دارید</Badge>
      <Button
        type="button"
        variant="outline"
        onClick={onDiscard}
        disabled={saving}
        className="ms-auto min-h-11"
      >
        لغو تغییرات
      </Button>
      <Button
        type="submit"
        disabled={!dirty || saving}
        className="min-h-11"
      >
        {saving ? "در حال ذخیره…" : saveLabel}
      </Button>
    </div>
  );
}

/* ------------------------------------------------------------ editor states */

type EditorState =
  | {
      kind: "item";
      categoryName: string;
      initial: ItemRow | null;
      categoryId?: string;
    }
  | { kind: "recipe"; item: ItemRow }
  | null;

type CategoryEditorState =
  | { kind: "add" }
  | { kind: "edit"; category: CategoryRow }
  | null;

type DeleteTarget =
  | { kind: "item"; category: CategoryRow; item: ItemRow }
  | { kind: "category"; category: CategoryRow }
  | null;

export default function EditMenuPage() {
  const params = useParams();
  const id = params.id as string;
  const router = useRouter();
  const searchParams = useSearchParams();
  const dispatch = useAppDispatch();
  const menu = useAppSelector((state) => state.menu.menu);
  const currentPlan = useAppSelector((state) => state.subscription.current);
  const pending = useAppSelector((state) => state.menu.pending);
  const menuError = useAppSelector((state) => state.menu.error);
  // The envelope behind `menuError`: only it carries the 403 status.
  const menuLastError = useAppSelector((state) => state.menu.lastError);

  const tabParam = searchParams.get("tab");
  const activeTab: MenuTabId = isMenuTabId(tabParam) ? tabParam : "content";

  const [confirmDeleteMenu, setConfirmDeleteMenu] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget>(null);
  const [categoryEditor, setCategoryEditor] =
    useState<CategoryEditorState>(null);
  const [editor, setEditor] = useState<EditorState>(null);
  const [search, setSearch] = useState("");
  const [revealItemId, setRevealItemId] = useState<string | null>(null);
  const [itemDirty, setItemDirty] = useState(false);
  const [recipeDirty, setRecipeDirty] = useState(false);
  const [pendingTab, setPendingTab] = useState<MenuTabId | null>(null);
  const [previewCompact, setPreviewCompact] = useState(true);
  const [langBlocked, setLangBlocked] = useState<{
    code: string;
    message: string;
  } | null>(null);
  const [savingSection, setSavingSection] = useState<
    "appearance" | "languages" | "settings" | null
  >(null);
  const [appearanceFormError, setAppearanceFormError] = useState<
    string | null
  >(null);
  const [languagesFormError, setLanguagesFormError] = useState<string | null>(
    null
  );
  const [settingsFormError, setSettingsFormError] = useState<string | null>(
    null
  );
  const [confirmRecipeLeave, setConfirmRecipeLeave] = useState(false);

  const [appearanceDirty, setAppearanceDirty] = useState(false);
  const [languagesDirty, setLanguagesDirty] = useState(false);
  const [settingsDirty, setSettingsDirty] = useState(false);

  const savingRef = useRef(false);
  const menuRef = useRef(menu);
  const submittedAppearanceRef = useRef<unknown>(null);
  const submittedLanguagesRef = useRef<unknown>(null);
  const submittedSettingsRef = useRef<unknown>(null);
  // Which menu each form was first seeded from: the empty initial values
  // read as "dirty" against a loaded menu, so the first seed per menu id is
  // unconditional and the clean-or-submitted rule governs later refreshes.
  const seededAppearanceIdRef = useRef<string | null>(null);
  const seededLanguagesIdRef = useRef<string | null>(null);
  const seededSettingsIdRef = useRef<string | null>(null);
  // Row element id to refocus after the overlay closes (editor-draft era
  // focus restore, kept for the full-page editors).
  const pendingFocusRef = useRef<string | null>(null);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  /* ---------------------------------------------------------- section forms */

  const appearanceForm = useForm<AppearanceInput, unknown, AppearanceValues>({
    resolver: zodResolver(appearanceSchema),
    defaultValues: { theme: "classic" },
    mode: "onChange",
  });
  const languagesForm = useForm<LanguagesInput, unknown, LanguagesValues>({
    resolver: zodResolver(languagesSchema),
    defaultValues: {
      languages: [DEFAULT_MENU_LANGUAGE],
      defaultLanguage: DEFAULT_MENU_LANGUAGE,
      translations: [],
    },
    mode: "onChange",
  });
  const settingsForm = useForm<SettingsInput, unknown, SettingsValues>({
    resolver: zodResolver(settingsSchema),
    defaultValues: { name: "" },
    mode: "onChange",
  });

  const watchedTheme = useWatch({
    control: appearanceForm.control,
    name: "theme",
  });
  const watchedAccent = useWatch({
    control: appearanceForm.control,
    name: "accent",
  });
  const watchedCardStyle = useWatch({
    control: appearanceForm.control,
    name: "cardStyle",
  });
  const watchedLanguages =
    useWatch({ control: languagesForm.control, name: "languages" }) ??
    [DEFAULT_MENU_LANGUAGE];
  const watchedDefaultLanguage =
    useWatch({
      control: languagesForm.control,
      name: "defaultLanguage",
    }) ?? DEFAULT_MENU_LANGUAGE;
  // Row badges read the draft being edited, not the published menu, so
  // filling a translation below updates its own status immediately.
  const watchedTranslations = useWatch({
    control: languagesForm.control,
    name: "translations",
  });
  // The translations editor translates from the settings tab's own fields.
  const watchedSettingsName = useWatch({
    control: settingsForm.control,
    name: "name",
  });
  const watchedSettingsDescription = useWatch({
    control: settingsForm.control,
    name: "description",
  });
  const watchedSlug = useWatch({
    control: settingsForm.control,
    name: "slug",
  });
  const slugDraft = watchedSlug?.trim().toLowerCase() ?? "";

  /* --------------------------------------------------------------- effects */

  useEffect(() => {
    if (id) dispatch(getMenu(id));
    return () => {
      dispatch(clearMenu());
    };
  }, [id, dispatch]);

  // The recipe button decides from the plan; a direct visit here has never
  // loaded it, and `null` reads as "allow" (Item.tsx pattern).
  useEffect(() => {
    if (currentPlan === null) dispatch(getCurrentPlan());
  }, [currentPlan, dispatch]);

  useEffect(() => {
    menuRef.current = menu;
  }, [menu]);

  // Re-seed each section when the server menu moves under it (a save in
  // another section, the bulk-translate pass) — but only from a clean form
  // or one whose values are exactly what was just submitted, so unsaved
  // typing is never thrown away by a refresh.
  useEffect(() => {
    if (!menu || menu.id !== id) return;
    const next = appearanceDefaults(menu);
    const shouldSeed =
      seededAppearanceIdRef.current !== menu.id ||
      !appearanceDirtyOf(appearanceForm.getValues(), menu) ||
      valuesEqual(
        appearanceForm.getValues(),
        submittedAppearanceRef.current
      );
    if (shouldSeed) {
      appearanceForm.reset(next);
      submittedAppearanceRef.current = snapshotValues(next);
      seededAppearanceIdRef.current = menu.id;
    }
    // The form objects are stable controls; keying on the menu alone keeps
    // a refresh from re-running (and re-resetting) on unrelated renders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menu, id]);

  useEffect(() => {
    if (!menu || menu.id !== id) return;
    const next = languagesDefaults(menu);
    const shouldSeed =
      seededLanguagesIdRef.current !== menu.id ||
      !languagesDirtyOf(languagesForm.getValues(), menu) ||
      valuesEqual(languagesForm.getValues(), submittedLanguagesRef.current);
    if (shouldSeed) {
      languagesForm.reset(next);
      submittedLanguagesRef.current = snapshotValues(next);
      seededLanguagesIdRef.current = menu.id;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menu, id]);

  useEffect(() => {
    if (!menu || menu.id !== id) return;
    const next = settingsDefaults(menu);
    const shouldSeed =
      seededSettingsIdRef.current !== menu.id ||
      !settingsDirtyOf(settingsForm.getValues(), menu) ||
      valuesEqual(settingsForm.getValues(), submittedSettingsRef.current);
    if (shouldSeed) {
      settingsForm.reset(next);
      submittedSettingsRef.current = snapshotValues(next);
      seededSettingsIdRef.current = menu.id;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menu, id]);

  // Dirty booleans follow the forms by subscription (no page re-render per
  // keystroke) and are recomputed when the baseline menu moves.
  useEffect(() => {
    const unsubscribe = appearanceForm.watch(() => {
      const loaded = menuRef.current;
      if (!loaded) return;
      const next = appearanceDirtyOf(appearanceForm.getValues(), loaded);
      setAppearanceDirty((current) => (current === next ? current : next));
    }).unsubscribe;
    return unsubscribe;
  }, [appearanceForm]);

  useEffect(() => {
    const unsubscribe = languagesForm.watch(() => {
      const loaded = menuRef.current;
      if (!loaded) return;
      const next = languagesDirtyOf(languagesForm.getValues(), loaded);
      setLanguagesDirty((current) => (current === next ? current : next));
    }).unsubscribe;
    return unsubscribe;
  }, [languagesForm]);

  useEffect(() => {
    const unsubscribe = settingsForm.watch(() => {
      const loaded = menuRef.current;
      if (!loaded) return;
      const next = settingsDirtyOf(settingsForm.getValues(), loaded);
      setSettingsDirty((current) => (current === next ? current : next));
    }).unsubscribe;
    return unsubscribe;
  }, [settingsForm]);

  useEffect(() => {
    if (!menu || menu.id !== id) return;
    setAppearanceDirty(appearanceDirtyOf(appearanceForm.getValues(), menu));
    setLanguagesDirty(languagesDirtyOf(languagesForm.getValues(), menu));
    setSettingsDirty(settingsDirtyOf(settingsForm.getValues(), menu));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menu, id]);

  // The default language has to stay one of the enabled languages.
  useEffect(() => {
    if (
      watchedLanguages.length > 0 &&
      !watchedLanguages.includes(
        watchedDefaultLanguage as (typeof watchedLanguages)[number]
      )
    ) {
      languagesForm.setValue("defaultLanguage", watchedLanguages[0], {
        shouldDirty: true,
      });
    }
  }, [watchedLanguages, watchedDefaultLanguage, languagesForm]);

  // Drop each form-level message as soon as its form is valid again.
  useEffect(() => {
    if (appearanceForm.formState.isValid) setAppearanceFormError(null);
  }, [appearanceForm.formState.isValid]);
  useEffect(() => {
    if (languagesForm.formState.isValid) setLanguagesFormError(null);
  }, [languagesForm.formState.isValid]);
  useEffect(() => {
    if (settingsForm.formState.isValid) setSettingsFormError(null);
  }, [settingsForm.formState.isValid]);

  /* ------------------------------------------------------------ reset/discard */

  const resetAppearance = useCallback(() => {
    const loaded = menuRef.current;
    if (!loaded) return;
    const next = appearanceDefaults(loaded);
    appearanceForm.reset(next);
    submittedAppearanceRef.current = snapshotValues(next);
    setAppearanceFormError(null);
    setAppearanceDirty(false);
  }, [appearanceForm]);

  const resetLanguages = useCallback(() => {
    const loaded = menuRef.current;
    if (!loaded) return;
    const next = languagesDefaults(loaded);
    languagesForm.reset(next);
    submittedLanguagesRef.current = snapshotValues(next);
    setLanguagesFormError(null);
    setLangBlocked(null);
    setLanguagesDirty(false);
  }, [languagesForm]);

  const resetSettings = useCallback(() => {
    const loaded = menuRef.current;
    if (!loaded) return;
    const next = settingsDefaults(loaded);
    settingsForm.reset(next);
    submittedSettingsRef.current = snapshotValues(next);
    setSettingsFormError(null);
    setSettingsDirty(false);
  }, [settingsForm]);

  const closeEditor = useCallback(() => {
    setEditor(null);
    setItemDirty(false);
    setRecipeDirty(false);
    const target = pendingFocusRef.current;
    pendingFocusRef.current = null;
    if (target) {
      requestAnimationFrame(() => {
        const el = document.getElementById(target);
        if (el) {
          el.scrollIntoView({ block: "nearest" });
          el.focus({ preventScroll: true });
        }
      });
    }
  }, []);

  const discardAll = useCallback(() => {
    resetAppearance();
    resetLanguages();
    resetSettings();
    closeEditor();
  }, [resetAppearance, resetLanguages, resetSettings, closeEditor]);

  const editorDirty = itemDirty || recipeDirty;
  const guard = useUnsavedGuard({
    dirty: appearanceDirty || languagesDirty || settingsDirty || editorDirty,
    onDiscard: discardAll,
  });
  const leaveCopy = leaveDialogCopy(guard.intent);

  /* ------------------------------------------------------------------- tabs */

  const switchTab = useCallback(
    (next: MenuTabId) => {
      router.replace(`/dashboard/menus/${id}?tab=${next}`, { scroll: false });
    },
    [router, id]
  );

  const requestTab = (next: MenuTabId) => {
    if (next === activeTab) return;
    const dirtyNow =
      activeTab === "appearance"
        ? appearanceDirty
        : activeTab === "languages"
          ? languagesDirty
          : activeTab === "settings"
            ? settingsDirty
            : false;
    if (dirtyNow) {
      setPendingTab(next);
      return;
    }
    switchTab(next);
  };

  const confirmTabSwitch = () => {
    if (!pendingTab) return;
    if (activeTab === "appearance") resetAppearance();
    else if (activeTab === "languages") resetLanguages();
    else if (activeTab === "settings") resetSettings();
    const next = pendingTab;
    setPendingTab(null);
    switchTab(next);
  };

  const cancelTabSwitch = () => {
    setPendingTab(null);
    const index = MENU_TABS.findIndex((tab) => tab.id === activeTab);
    requestAnimationFrame(() =>
      tabRefs.current[index]?.focus({ preventScroll: true })
    );
  };

  // Roving tabindex: arrows move (RTL: Left = next, Right = previous) and
  // activate, Home/End jump to the ends.
  const onTabKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const index = MENU_TABS.findIndex((tab) => tab.id === activeTab);
    let nextIndex: number | null = null;
    if (event.key === "ArrowLeft") nextIndex = index + 1;
    else if (event.key === "ArrowRight") nextIndex = index - 1;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = MENU_TABS.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const wrapped =
      (nextIndex + MENU_TABS.length) % MENU_TABS.length;
    const target = MENU_TABS[wrapped];
    tabRefs.current[wrapped]?.focus();
    requestTab(target.id);
  };

  /* ------------------------------------------------------------ section saves */

  const saveAppearance = async (data: AppearanceValues) => {
    const loaded = menuRef.current;
    if (savingRef.current || !loaded || loaded.id !== id) return;
    savingRef.current = true;
    setSavingSection("appearance");
    const accent = normalizeMenuAccent(data.accent);
    const cardStyle = normalizeMenuCardStyle(data.cardStyle);
    const accentChanged = accent !== normalizeMenuAccent(loaded.accent);
    const cardStyleChanged =
      cardStyle !== normalizeMenuCardStyle(loaded.cardStyle);
    try {
      const res = await dispatch(
        updateMenu(
          asUpdateMenuPayload({
            id: loaded.id,
            theme: data.theme,
            ...(accentChanged
              ? { accent: accent ?? MENU_APPEARANCE_AUTO }
              : {}),
            ...(cardStyleChanged
              ? { cardStyle: cardStyle ?? MENU_APPEARANCE_AUTO }
              : {}),
          })
        )
      ).unwrap();
      submittedAppearanceRef.current = snapshotValues(
        appearanceForm.getValues()
      );
      notifySuccess(res.message, "ظاهر منو ذخیره شد");
    } catch (err) {
      applyFieldErrors(err, appearanceForm);
      notifyError(err);
    } finally {
      savingRef.current = false;
      setSavingSection(null);
    }
  };

  const saveLanguages = async (data: LanguagesValues) => {
    const loaded = menuRef.current;
    if (savingRef.current || !loaded || loaded.id !== id) return;
    savingRef.current = true;
    setSavingSection("languages");
    const languages = data.languages?.length
      ? data.languages
      : [DEFAULT_MENU_LANGUAGE];
    const defaultLanguage = (languages as string[]).includes(
      data.defaultLanguage ?? ""
    )
      ? (data.defaultLanguage as string)
      : languages[0];
    try {
      const res = await dispatch(
        updateMenu(
          asUpdateMenuPayload({
            id: loaded.id,
            languages,
            defaultLanguage,
            translations: data.translations ?? [],
          })
        )
      ).unwrap();
      submittedLanguagesRef.current = snapshotValues(
        languagesForm.getValues()
      );
      notifySuccess(res.message, "زبان‌های منو ذخیره شد");
    } catch (err) {
      applyFieldErrors(err, languagesForm);
      notifyError(err);
    } finally {
      savingRef.current = false;
      setSavingSection(null);
    }
  };

  const saveSettings = async (data: SettingsValues) => {
    const loaded = menuRef.current;
    if (savingRef.current || !loaded || loaded.id !== id) return;
    savingRef.current = true;
    setSavingSection("settings");
    const description = data.description?.trim() ?? "";
    const slug = data.slug?.trim().toLowerCase() ?? "";
    const image = data.image;
    try {
      const res = await dispatch(
        updateMenu(
          asUpdateMenuPayload({
            id: loaded.id,
            name: data.name,
            // Always sent, even when cleared to "": the DTO has no minimum
            // length and the repository writes whenever the key is present,
            // so omitting it would silently keep the old text while the
            // success toast claimed the clear had saved.
            description,
            ...(slug ? { slug } : {}),
            ...(image instanceof File ||
            (typeof image === "string" && image !== "")
              ? { image }
              : {}),
          })
        )
      ).unwrap();
      submittedSettingsRef.current = snapshotValues(settingsForm.getValues());
      notifySuccess(res.message, "تنظیمات منو ذخیره شد");
    } catch (err) {
      applyFieldErrors(err, settingsForm);
      const status =
        (err as { statusCode?: number; status?: number })?.statusCode ??
        (err as { statusCode?: number; status?: number })?.status ??
        (err as { response?: { status?: number } })?.response?.status;
      if (status === 409) {
        settingsForm.setError("slug", {
          type: "server",
          message: "این نشانی در دسترس نیست؛ نشانی دیگری وارد کنید",
        });
      }
      notifyError(err);
    } finally {
      savingRef.current = false;
      setSavingSection(null);
    }
  };

  /* --------------------------------------------------------------- deletes */

  const confirmDeleteTarget = async () => {
    const target = deleteTarget;
    if (!target) return;
    try {
      if (target.kind === "item") {
        if (!target.item.id) return;
        const res = await dispatch(deleteItem(target.item.id)).unwrap();
        notifySuccess(res.message, "آیتم حذف شد");
      } else {
        if (!target.category.id) return;
        const res = await dispatch(
          deleteCategory(target.category.id)
        ).unwrap();
        notifySuccess(res.message, "دسته حذف شد");
      }
    } catch (err) {
      notifyError(err);
    } finally {
      setDeleteTarget(null);
    }
  };

  const handleDeleteMenu = () => {
    const loaded = menuRef.current;
    if (!loaded || loaded.id !== id) return;
    dispatch(deleteMenu(loaded.id))
      .unwrap()
      .then((res) => {
        notifySuccess(res.message, "منو حذف شد");
        router.push("/dashboard/menus");
      })
      .catch((err) => {
        notifyError(err);
      })
      .finally(() => setConfirmDeleteMenu(false));
  };

  /* -------------------------------------------------------------- openers */

  const openAddItem = (category: CategoryRow) => {
    pendingFocusRef.current = null;
    setEditor({
      kind: "item",
      categoryName: category.name,
      initial: null,
      categoryId: category.id,
    });
  };

  const openEditItem = (category: CategoryRow, item: ItemRow) => {
    pendingFocusRef.current = item.id ? `menu-item-${item.id}` : null;
    setEditor({
      kind: "item",
      categoryName: category.name,
      initial: item,
      categoryId: category.id,
    });
  };

  const openRecipe = (item: ItemRow) => {
    pendingFocusRef.current = item.id ? `menu-item-${item.id}` : null;
    setEditor({ kind: "recipe", item });
  };

  const handleItemSaved = (createdId?: string) => {
    if (createdId) {
      setEditor(null);
      setItemDirty(false);
      pendingFocusRef.current = null;
      setRevealItemId(createdId);
      return;
    }
    closeEditor();
  };

  const copyPublicLink = async () => {
    const loaded = menuRef.current;
    if (!loaded?.slug) return;
    const href = getPublicMenuUrl(loaded.slug);
    const absolute =
      typeof window !== "undefined"
        ? `${window.location.origin}${href}`
        : href;
    try {
      await navigator.clipboard.writeText(absolute);
      notifySuccess("لینک عمومی منو کپی شد");
    } catch {
      notifyError("کپی انجام نشد؛ می‌توانید نشانی را انتخاب کنید.");
    }
  };

  /* ----------------------------------------------------------- languages tab */

  const toggleLanguage = (code: string, checked: boolean) => {
    setLangBlocked(null);
    const active = watchedLanguages as string[];
    if (checked) {
      const next = canonicalLanguageOrder([...active, code]);
      languagesForm.setValue(
        "languages",
        next as (typeof watchedLanguages)[number][],
        { shouldDirty: true, shouldValidate: true }
      );
      return;
    }
    if (code === watchedDefaultLanguage) {
      setLangBlocked({
        code,
        message: "ابتدا یک زبان پیش‌فرض دیگر انتخاب کنید",
      });
      return;
    }
    if (active.length <= 1) {
      setLangBlocked({ code, message: "حداقل یک زبان باید فعال باشد" });
      return;
    }
    languagesForm.setValue(
      "languages",
      active.filter((c) => c !== code) as (typeof watchedLanguages)[number][],
      { shouldDirty: true, shouldValidate: true }
    );
  };

  /* ------------------------------------------------------------ derived data */

  const categories = useMemo<CategoryRow[]>(
    () =>
      menu && menu.id === id
        ? menu.categories.map((category) => loadedCategoryToRow(category))
        : [],
    [menu, id]
  );

  const recipeEnabled =
    currentPlan === null ||
    isFeatureAllowed(currentPlan.plan.limits, "inventory");

  const anySaving = savingSection !== null;

  // One decision for loading / empty / error / stale (#100): a failed fetch
  // must never render as «منویی پیدا نشد».
  const detailState = classifyLoad({
    pending,
    error: menuError,
    count: menu ? 1 : 0,
  });

  if (detailState === "loading") {
    return (
      <div className="p-6 text-center text-sm text-stone-500 dark:text-stone-400">
        در حال دریافت...
      </div>
    );
  }

  if (detailState === "error") {
    return (
      <div className="space-y-4 p-6 text-center">
        <ErrorState
          error={menuLastError}
          message={loadErrorMessage(menuError, "دریافت منو انجام نشد")}
          onRetry={() => dispatch(getMenu(id))}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => router.push("/dashboard/menus")}
        >
          بازگشت به لیست منوها
        </Button>
      </div>
    );
  }

  if (detailState === "empty") {
    return (
      <div className="space-y-4 p-6 text-center">
        <p className="text-sm text-stone-500 dark:text-stone-400">
          منویی پیدا نشد.
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => router.push("/dashboard/menus")}
        >
          بازگشت به لیست منوها
        </Button>
      </div>
    );
  }

  if (!menu) return null;

  // Ordering is a plan capability, not a per-menu switch: the owner badge and
  // the public menu banner answer from the same rule (the shared plan gate).
  // While the plan snapshot loads the badge stays neutral instead of guessing.
  const ordering = orderingBadge(featureGate(currentPlan?.plan.limits, "orders"));
  const appearanceSummaryLine = appearanceSummary({
    theme: watchedTheme,
    accent: watchedAccent,
    cardStyle: watchedCardStyle,
  });
  const previewCategory = menu.categories.find(
    (category) => category.items.length > 0
  );
  const slugOrigin =
    typeof window !== "undefined" ? window.location.origin : "";

  return (
    <>
      <ConfirmDialog
        isOpen={confirmDeleteMenu}
        title="حذف منو"
        description={`منوی «${menu.name}» حذف می‌شود؛ همهٔ دسته‌ها و آیتم‌های آن هم با آن حذف می‌شوند و این کار قابل بازگشت نیست.`}
        confirmText="بله، حذف کن"
        cancelText="لغو"
        pending={pending}
        onConfirm={handleDeleteMenu}
        onCancel={() => setConfirmDeleteMenu(false)}
      />
      <ConfirmDialog
        isOpen={deleteTarget !== null}
        title={deleteTarget?.kind === "category" ? "حذف دسته‌بندی" : "حذف آیتم"}
        description={
          deleteTarget?.kind === "category"
            ? "با حذف این دسته‌بندی، همه آیتم‌های داخل آن هم حذف می‌شوند. این کار قابل بازگشت نیست."
            : "آیا مطمئن هستید که می‌خواهید این آیتم را حذف کنید؟ این کار قابل بازگشت نیست."
        }
        confirmText="بله، حذف کن"
        cancelText="لغو"
        pending={pending}
        onConfirm={confirmDeleteTarget}
        onCancel={() => setDeleteTarget(null)}
      />
      <ConfirmDialog
        isOpen={guard.intent !== null}
        title={leaveCopy.title}
        description={leaveCopy.description}
        confirmText={leaveCopy.confirmText}
        cancelText={leaveCopy.cancelText}
        onConfirm={guard.discard}
        onCancel={guard.stay}
      />
      <ConfirmDialog
        isOpen={pendingTab !== null}
        title="تغییرات ذخیره‌نشده"
        description="تغییرات شما هنوز ذخیره نشده است"
        confirmText="بدون ذخیره ادامه بده"
        cancelText="ماندن"
        tone="default"
        onConfirm={confirmTabSwitch}
        onCancel={cancelTabSwitch}
      />
      <ConfirmDialog
        isOpen={confirmRecipeLeave}
        title="تغییرات ذخیره‌نشده"
        description="تغییرات شما هنوز ذخیره نشده است"
        confirmText="بدون ذخیره خارج شو"
        cancelText="به ویرایش برگرد"
        tone="default"
        onConfirm={() => {
          setConfirmRecipeLeave(false);
          closeEditor();
        }}
        onCancel={() => setConfirmRecipeLeave(false)}
      />

      <div className="mx-auto max-w-5xl space-y-6 p-4 md:p-8">
        {detailState === "stale" && (
          <StaleNotice onRetry={() => dispatch(getMenu(id))} />
        )}

        <Card>
          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              variant="outline"
              onClick={() => guard.requestLeave("/dashboard/menus")}
              className="min-h-11 shrink-0 gap-2"
            >
              <ArrowRight size={16} aria-hidden="true" />
              بازگشت به منوها
            </Button>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="truncate text-2xl font-bold text-stone-900 dark:text-stone-100 md:text-3xl">
                  {menu.name}
                </h1>
                <Badge tone={ordering.tone}>{ordering.label}</Badge>
                {ordering.upgrade && (
                  <Link
                    href="/dashboard/settings/billing"
                    className="inline-flex items-center gap-1 rounded-full border border-ember-500/40 px-2.5 py-0.5 text-xs font-medium text-ember-700 transition-colors hover:bg-ember-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500 motion-reduce:transition-none dark:border-ember-300/40 dark:text-ember-100 dark:hover:bg-ember-500/20"
                  >
                    <Sparkles size={12} aria-hidden="true" />
                    ارتقای اشتراک
                  </Link>
                )}
              </div>
            </div>
            {menu.slug && (
              <div className="flex shrink-0 items-center gap-1">
                <a
                  href={getPublicMenuUrl(menu.slug)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 text-sm font-medium text-stone-800 transition hover:border-ember-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500 motion-reduce:transition-none dark:border-white/10 dark:bg-night-800 dark:text-stone-100"
                >
                  منوی عمومی
                  <ExternalLink size={14} aria-hidden="true" />
                </a>
                <button
                  type="button"
                  onClick={() => void copyPublicLink()}
                  aria-label="کپی لینک منوی عمومی"
                  title="کپی لینک"
                  className="grid min-h-11 min-w-11 cursor-pointer place-items-center rounded-xl border border-stone-300 bg-white text-stone-600 transition hover:border-ember-500 hover:text-ember-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500 motion-reduce:transition-none dark:border-white/10 dark:bg-night-800 dark:text-stone-300 dark:hover:text-ember-200"
                >
                  <Copy size={16} aria-hidden="true" />
                </button>
                <Link
                  href={`/dashboard/menus/${id}/qr`}
                  aria-label="نمایش QR منو"
                  title="نمایش QR منو"
                  className="grid min-h-11 min-w-11 place-items-center rounded-xl border border-stone-300 bg-white text-stone-600 transition hover:border-ember-500 hover:text-ember-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500 motion-reduce:transition-none dark:border-white/10 dark:bg-night-800 dark:text-stone-300 dark:hover:text-ember-200"
                >
                  <QrCode size={18} aria-hidden="true" />
                </Link>
              </div>
            )}
          </div>
        </Card>

        <div
          role="tablist"
          aria-label="بخش‌های منو"
          onKeyDown={onTabKeyDown}
          className="flex border-b border-stone-200 dark:border-white/10"
        >
          {MENU_TABS.map((tab, index) => {
            const selected = tab.id === activeTab;
            return (
              <button
                key={tab.id}
                ref={(el) => {
                  tabRefs.current[index] = el;
                }}
                type="button"
                role="tab"
                id={`menu-tab-${tab.id}`}
                aria-selected={selected}
                aria-controls={`menu-panel-${tab.id}`}
                tabIndex={selected ? 0 : -1}
                onClick={() => requestTab(tab.id)}
                className={`min-h-11 min-w-0 flex-1 cursor-pointer border-b-2 px-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ember-500 motion-reduce:transition-none ${
                  selected
                    ? "border-ember-500 font-bold text-ember-700 dark:border-ember-400 dark:text-ember-100"
                    : "border-transparent font-medium text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-100"
                }`}
              >
                <span className="block truncate">{tab.label}</span>
              </button>
            );
          })}
        </div>

        {activeTab === "content" && (
          <section
            role="tabpanel"
            id="menu-panel-content"
            aria-labelledby="menu-tab-content"
          >
            <MenuContentList
              categories={categories}
              recipeEnabled={recipeEnabled}
              search={search}
              onSearchChange={setSearch}
              onAddCategory={() => setCategoryEditor({ kind: "add" })}
              onEditCategory={(category) =>
                setCategoryEditor({ kind: "edit", category })
              }
              onAddItem={openAddItem}
              onEditItem={openEditItem}
              onOpenRecipe={openRecipe}
              onRequestDeleteItem={(category, item) =>
                setDeleteTarget({ kind: "item", category, item })
              }
              onRequestDeleteCategory={(category) =>
                setDeleteTarget({ kind: "category", category })
              }
              revealItemId={revealItemId}
              onRevealed={() => setRevealItemId(null)}
            />
          </section>
        )}

        {activeTab === "appearance" && (
          <section
            role="tabpanel"
            id="menu-panel-appearance"
            aria-labelledby="menu-tab-appearance"
          >
            <form
              onSubmit={appearanceForm.handleSubmit(saveAppearance, () =>
                setAppearanceFormError(FORM_ERROR)
              )}
              className="space-y-4"
            >
              <div className="flex min-w-0 flex-wrap gap-1.5 text-xs">
                {[
                  appearanceSummaryLine.themeLabel,
                  appearanceSummaryLine.accentLabel,
                  appearanceSummaryLine.cardStyleLabel,
                ].map((label) => (
                  <span
                    key={label}
                    className="max-w-full truncate rounded-full border border-stone-200 bg-stone-50 px-2.5 py-1 text-stone-700 dark:border-white/10 dark:bg-white/5 dark:text-stone-300"
                  >
                    {label}
                  </span>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {appearanceDirty ? (
                  <Badge tone="warning">پیش‌نمایش تغییرات ثبت‌نشده</Badge>
                ) : (
                  <p className="text-xs text-stone-500 dark:text-stone-400">
                    این پیش‌نمایش، ظاهر فعلی منوی منتشرشده است
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => setPreviewCompact((compact) => !compact)}
                  className="ms-auto inline-flex min-h-11 cursor-pointer items-center rounded-lg px-2 text-sm font-medium text-ember-700 transition hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500 motion-reduce:transition-none dark:text-ember-200"
                >
                  {previewCompact ? "پیش‌نمایش بزرگ" : "پیش‌نمایش کوچک"}
                </button>
              </div>

              <MenuAppearancePreview
                showOrderAction={false}
                compact={previewCompact}
                theme={normalizeMenuTheme(watchedTheme)}
                accent={normalizeMenuAccent(watchedAccent)}
                cardStyle={normalizeMenuCardStyle(watchedCardStyle)}
                menuName={menu.name}
                categoryName={previewCategory?.name}
                items={
                  previewCategory
                    ? previewCategory.items.map((item) => ({
                        name: item.name,
                        description: item.description,
                        price: item.price,
                      }))
                    : undefined
                }
              />

              <Controller
                control={appearanceForm.control}
                name="theme"
                render={({ field, fieldState }) => (
                  <div className="flex min-w-0 flex-col space-y-2">
                    <span className="text-sm font-medium text-stone-700 dark:text-stone-300">
                      قالب منو
                    </span>
                    <ThemeGallery
                      value={normalizeMenuTheme(field.value)}
                      onChange={(theme) => field.onChange(theme)}
                      compact
                    />
                    {fieldState.error && (
                      <p role="alert" className="text-sm text-red-500">
                        {fieldState.error.message}
                      </p>
                    )}
                  </div>
                )}
              />
              <AccentSelectField
                control={appearanceForm.control}
                name="accent"
                themeName="theme"
                compact
              />
              <CardStyleSelectField
                control={appearanceForm.control}
                name="cardStyle"
                themeName="theme"
                compact
              />

              {appearanceFormError && (
                <p role="alert" className="text-sm text-red-500">
                  {appearanceFormError}
                </p>
              )}
              <SectionSaveBar
                dirty={appearanceDirty}
                saving={savingSection === "appearance"}
                saveLabel="ذخیرهٔ ظاهر"
                onDiscard={resetAppearance}
              />
            </form>
          </section>
        )}

        {activeTab === "languages" && (
          <section
            role="tabpanel"
            id="menu-panel-languages"
            aria-labelledby="menu-tab-languages"
          >
            <form
              onSubmit={languagesForm.handleSubmit(saveLanguages, () =>
                setLanguagesFormError(FORM_ERROR)
              )}
              className="space-y-4"
            >
              <div className="space-y-2">
                {MENU_LANGUAGES.map((language) => {
                  const code = language.code;
                  const active = (watchedLanguages as string[]).includes(code);
                  const isDefault = watchedDefaultLanguage === code;
                  const draftTranslations =
                    watchedTranslations ?? menu.translations;
                  const coverage = languageCoverage(
                    { ...menu, translations: draftTranslations },
                    code
                  );
                  const menuEntry = (draftTranslations ?? []).find(
                    (entry) => entry.lang === code
                  );
                  const entryLabel =
                    active && !isDefault
                      ? translationEntryStatus({
                          name: menuEntry?.name,
                          description: menuEntry?.description,
                          sourceDescription:
                            watchedSettingsDescription ?? menu.description,
                          fields: ["name", "description"],
                        })
                      : null;
                  return (
                    <div
                      key={code}
                      className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-stone-200 bg-white p-3 dark:border-white/10 dark:bg-night-800"
                    >
                      <div className="flex min-w-0 flex-1 basis-full flex-wrap items-center gap-2 sm:basis-auto">
                        <span
                          dir={language.dir}
                          className="text-sm font-medium text-stone-800 dark:text-stone-100"
                        >
                          {language.label}
                        </span>
                        {entryLabel && (
                          <Badge
                            tone={
                              entryLabel === "تکمیل"
                                ? "success"
                                : entryLabel ===
                                    "نام ترجمه شده · بدون توضیح"
                                  ? "neutral"
                                  : "warning"
                            }
                          >
                            {entryLabel}
                          </Badge>
                        )}
                        {active && coverage.total > 0 && (
                          <span className="text-xs text-stone-500 dark:text-stone-400">
                            {formatNumber(coverage.done)} از{" "}
                            {formatNumber(coverage.total)} متن ترجمه شده
                          </span>
                        )}
                      </div>
                      <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-stone-700 dark:text-stone-200">
                        <input
                          type="checkbox"
                          checked={active}
                          onChange={(event) =>
                            toggleLanguage(code, event.target.checked)
                          }
                          className="h-5 w-5 shrink-0 cursor-pointer accent-ember-500"
                        />
                        فعال
                      </label>
                      <label
                        className={`flex min-h-11 items-center gap-2 text-sm ${
                          active
                            ? "cursor-pointer text-stone-700 dark:text-stone-200"
                            : "cursor-not-allowed text-stone-400 dark:text-stone-500"
                        }`}
                      >
                        <input
                          type="radio"
                          name="menu-default-language"
                          checked={isDefault}
                          disabled={!active}
                          onChange={() =>
                            languagesForm.setValue("defaultLanguage", code, {
                              shouldDirty: true,
                              shouldValidate: true,
                            })
                          }
                          className="h-5 w-5 shrink-0 cursor-pointer accent-ember-500 disabled:cursor-not-allowed"
                        />
                        پیش‌فرض
                      </label>
                      {langBlocked?.code === code && (
                        <p
                          role="alert"
                          className="basis-full text-sm text-red-500"
                        >
                          {langBlocked.message}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>

              <TranslationsEditor
                control={languagesForm.control}
                name="translations"
                languages={watchedLanguages as string[]}
                defaultLanguage={watchedDefaultLanguage}
                fields={["name", "description"]}
                nameLabel="نام منو"
                descriptionLabel="توضیحات منو"
                setValue={languagesForm.setValue}
                sourceName={watchedSettingsName}
                sourceDescription={watchedSettingsDescription}
              />

              <TranslateMenuCard
                disabled={languagesDirty || settingsDirty || anySaving}
                disabledReason={
                  languagesDirty || settingsDirty
                    ? "ابتدا تغییرات زبان‌ها یا تنظیمات را ذخیره یا لغو کنید؛ ترجمهٔ گروهی مستقیم روی منوی منتشرشده ثبت می‌شود و فقط متن‌های خالی را پر می‌کند."
                    : undefined
                }
              />

              {languagesFormError && (
                <p role="alert" className="text-sm text-red-500">
                  {languagesFormError}
                </p>
              )}
              <SectionSaveBar
                dirty={languagesDirty}
                saving={savingSection === "languages"}
                saveLabel="ذخیرهٔ زبان‌ها"
                onDiscard={resetLanguages}
              />
            </form>
          </section>
        )}

        {activeTab === "settings" && (
          <section
            role="tabpanel"
            id="menu-panel-settings"
            aria-labelledby="menu-tab-settings"
            className="space-y-4"
          >
            <form
              onSubmit={settingsForm.handleSubmit(saveSettings, () =>
                setSettingsFormError(FORM_ERROR)
              )}
              className="space-y-4"
            >
              <div className="space-y-4 rounded-2xl border border-stone-200 bg-white p-6 shadow-sm dark:border-white/10 dark:bg-night-800">
                <InputField
                  control={settingsForm.control}
                  name="name"
                  label="نام منو"
                  placeholder="مثلاً منوی ناهار"
                  requirement="required"
                />
                <InputField
                  control={settingsForm.control}
                  name="description"
                  label="توضیحات"
                  placeholder="توضیح کوتاهی درباره منو"
                  requirement="optional"
                />
                <FileUploadField
                  control={settingsForm.control}
                  name="image"
                  label="تصویر منو — بدون انتخاب، تصویر قبلی حفظ می‌شود"
                  requirement="optional"
                  allowGallery
                  existingUrl={
                    menu.image ? getUploadUrl(menu.image) : undefined
                  }
                />
              </div>

              <Card className="space-y-3">
                <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100">
                  لینک منو
                </h3>
                <PublicLinkBox slug={menu.slug} />
                <div>
                  <InputField
                    control={settingsForm.control}
                    name="slug"
                    label="نشانی اینترنتی جدید"
                    placeholder="مثلاً lunch-menu"
                    requirement="optional"
                    dir="ltr"
                  />
                  <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                    <p className="min-w-0 flex-1 text-xs text-stone-500 dark:text-stone-400">
                      خالی بماند، نشانی فعلی حفظ می‌شود. فقط حروف کوچک انگلیسی،
                      عدد و خط تیره.
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        settingsForm.setValue(
                          "slug",
                          generateShortSlug(),
                          { shouldValidate: true, shouldDirty: true }
                        )
                      }
                      className="min-h-11 shrink-0 cursor-pointer rounded-lg px-2 text-xs font-medium text-ember-700 transition hover:text-ember-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500 motion-reduce:transition-none dark:text-ember-200 dark:hover:text-ember-100"
                    >
                      تولید خودکار
                    </button>
                  </div>
                </div>
                {slugDraft && slugDraft !== menu.slug && (
                  <div className="space-y-2">
                    <code
                      dir="ltr"
                      className="block truncate rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 text-xs text-stone-700 dark:border-white/10 dark:bg-white/5 dark:text-stone-300"
                    >
                      نشانی جدید: {slugOrigin}/menu/{slugDraft}
                    </code>
                    <p className="rounded-xl bg-amber-100 p-3 text-sm text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
                      ممکن است لینک‌ها و QRهای قبلی دیگر کار نکنند
                    </p>
                  </div>
                )}
              </Card>

              {settingsFormError && (
                <p role="alert" className="text-sm text-red-500">
                  {settingsFormError}
                </p>
              )}
              <SectionSaveBar
                dirty={settingsDirty}
                saving={savingSection === "settings"}
                saveLabel="ذخیرهٔ تنظیمات"
                onDiscard={resetSettings}
              />
            </form>

            <Card className="space-y-3">
              <h3 className="text-base font-semibold text-red-600 dark:text-red-400">
                حذف منو
              </h3>
              <p className="text-sm text-stone-500 dark:text-stone-400">
                حذف منو قابل بازگشت نیست.
              </p>
              <Button
                type="button"
                variant="outline"
                onClick={() => setConfirmDeleteMenu(true)}
                className="min-h-11 border-red-300 text-red-600 dark:border-red-500/40 dark:text-red-400"
              >
                حذف منو
              </Button>
            </Card>
          </section>
        )}
      </div>

      {categoryEditor && (
        <AddEditCategoryModal
          isOpen
          onClose={() => setCategoryEditor(null)}
          menuId={menu.id}
          {...(categoryEditor.kind === "edit"
            ? {
                defaultValue: {
                  categoryId: categoryEditor.category.id ?? "",
                  name: categoryEditor.category.name,
                  image:
                    typeof categoryEditor.category.image === "string"
                      ? categoryEditor.category.image
                      : "",
                  translations: categoryEditor.category.translations,
                },
              }
            : {})}
        />
      )}

      {editor?.kind === "item" && (
        <ItemEditor
          categoryName={editor.categoryName}
          initial={editor.initial}
          categoryId={editor.categoryId}
          onClose={closeEditor}
          onSaved={handleItemSaved}
          onDirtyChange={setItemDirty}
        />
      )}

      {editor?.kind === "recipe" && editor.item.id && (
        <MenuEditorShell
          title={`رسپی ${editor.item.name}`}
          onBack={() =>
            recipeDirty ? setConfirmRecipeLeave(true) : closeEditor()
          }
        >
          <div className="px-1">
            <RecipeForm
              menuItemId={editor.item.id}
              onSaved={closeEditor}
              onDirtyChange={setRecipeDirty}
            />
          </div>
        </MenuEditorShell>
      )}
    </>
  );
}
