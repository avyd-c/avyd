"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { ArrowRight, Sparkles, Trash2 } from "lucide-react";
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
import { ThemeSelectField } from "@/components/forms/fields/ThemeSelectField";
import {
  AccentSelectField,
  CardStyleSelectField,
} from "@/components/menus/appearance/AppearanceFields";
import CategoryList from "@/components/menus/CategoryList";
import DraftSaveBar from "@/components/menus/draft/DraftSaveBar";
import { PublicLinkBox } from "@/components/menus/PublicLinkBox";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  createCategory,
  createItem,
  deleteCategory,
  deleteItem,
  deleteMenu,
  getMenu,
  updateCategory,
  updateItem,
  updateMenu,
} from "@/store/menu/action";
import { clearMenu } from "@/store/menu/menuSlice";
import { getCurrentPlan } from "@/store/subscription/action";
import { featureGate } from "@/store/subscription/format";
import { notifySuccess, notifyError } from "@/libs/toast";
import { applyFieldErrors } from "@/libs/api-errors";
import { getUploadUrl } from "@/libs/menu-image";
import {
  slugSchema,
  themeSchema,
  accentSchema,
  cardStyleSchema,
  descriptionSchema,
  menuLanguagesSchema,
  menuLangSchema,
  menuTranslationSchema,
  cerateCategorySchema,
  updateCategorySchema,
  cerateItemSchema,
  updateItemSchema,
  galleryImageSchema,
  type cerateItemValues,
  type updateItemValues,
} from "@/features/menu/schemas";
import {
  adoptServerTranslations,
  captureNewId,
  categoryChanged,
  categoryTranslations,
  collectMenuIds,
  draftFromMenu,
  firstIssueMessage,
  forgetSettledDeletes,
  isDraftDirty,
  isHeaderDirty,
  itemChanged,
  itemTranslations,
  newDraftKey,
  translationsEqual,
} from "@/features/menu/editor-draft";
import type {
  DraftController,
  DraftItemValues,
  DraftCategoryValues,
  LoadedMenu,
  MenuDraft,
} from "@/features/menu/editor-draft";
import {
  generateShortSlug,
  MENU_THEME_OPTIONS,
  normalizeMenuTheme,
} from "@/features/menu/themes";
import {
  MENU_APPEARANCE_AUTO,
  normalizeMenuAccent,
  normalizeMenuCardStyle,
} from "@/features/menu/appearance";
import {
  MENU_LANGUAGES,
  DEFAULT_MENU_LANGUAGE,
} from "@/features/menu/languages";
import { orderingBadge } from "@/features/menu/ordering";
import { useUnsavedGuard } from "@/features/dashboard/use-unsaved-guard";
import { leaveDialogCopy } from "@/features/dashboard/unsaved-guard";
import { SelectInput } from "@/components/forms/fields/SelectField";
import { MultiSelectInput } from "@/components/forms/fields/MultiSelectInput";
import { TranslationsEditor } from "@/components/menus/TranslationsEditor";
import { TranslateMenuCard } from "@/components/menus/TranslateMenuCard";

const editMenuHeaderSchema = z.object({
  name: z.string().min(2, "نام منو حداقل ۲ کاراکتر باشد").max(80),
  image: galleryImageSchema("تصویر منو الزامی است").optional(),
  slug: slugSchema.optional(),
  theme: themeSchema.optional(),
  accent: accentSchema,
  cardStyle: cardStyleSchema,
  description: descriptionSchema.optional(),
  languages: menuLanguagesSchema,
  defaultLanguage: menuLangSchema.optional(),
  translations: z.array(menuTranslationSchema).max(8).optional().default([]),
});

type editMenuHeaderValues = z.infer<typeof editMenuHeaderSchema>;
type editMenuHeaderInput = z.input<typeof editMenuHeaderSchema>;

/**
 * A rejected submit is otherwise a dead button: nothing is sent and the only
 * trace is a red line under whichever field failed, which the owner may be
 * looking past. This says it happened, once, in Persian.
 */
const FORM_ERROR = "فرم کامل نیست. فیلدهای مشخص‌شده را بررسی کنید.";

/**
 * The header form's starting values for a loaded menu.
 *
 * `image` is left empty on purpose: the field holds only a `File` the owner
 * just picked, and an untouched menu has none. "Keep the stored picture" is
 * spelled by the field being empty, not by it holding the old path.
 */
const headerDefaults = (menu: LoadedMenu): editMenuHeaderInput => ({
  name: menu.name,
  image: undefined,
  slug: menu.slug || undefined,
  // `normalizeMenuTheme` keeps whatever theme the menu already has; the old
  // `=== "midnight" ? … : "classic"` test rewrote every other theme to
  // classic as soon as the page loaded.
  theme: normalizeMenuTheme(menu.theme),
  // Raw overrides, not resolved values: `undefined` means "the theme decides",
  // which is exactly what keeps an untouched menu clean for the dirty check.
  accent: normalizeMenuAccent(menu.accent) ?? undefined,
  cardStyle: normalizeMenuCardStyle(menu.cardStyle) ?? undefined,
  description: menu.description || undefined,
  languages: menu.languages?.length ? menu.languages : [DEFAULT_MENU_LANGUAGE],
  defaultLanguage: menu.defaultLanguage || DEFAULT_MENU_LANGUAGE,
  translations: menu.translations ?? [],
});

export default function EditMenuPage() {
  const params = useParams();
  const id = params.id as string;
  const router = useRouter();
  const dispatch = useAppDispatch();
  const menu = useAppSelector((state) => state.menu.menu);
  const currentPlan = useAppSelector((state) => state.subscription.current);
  const pending = useAppSelector((state) => state.menu.pending);
  const menuError = useAppSelector((state) => state.menu.error);
  // The envelope behind `menuError`: only it carries the 403 status.
  const menuLastError = useAppSelector((state) => state.menu.lastError);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // The whole menu, held in memory until the owner presses «ذخیره». `draft` is
  // the working copy and `baseline` the state the server holds; the page is
  // dirty exactly where the two disagree.
  const [draft, setDraft] = useState<MenuDraft | null>(null);
  const [baseline, setBaseline] = useState<MenuDraft | null>(null);
  /**
   * Which menu the draft was built from.
   *
   * Every write on this page answers with the whole refreshed menu, so `menu`
   * changes several times during one save. Keying on the id is what keeps the
   * draft pinned to the snapshot the sequence is working from: the effect
   * below re-baselines only for a menu it has not seen, and «ذخیره» and «لغو
   * تغییرات» clear the key on purpose to ask for one re-baseline, while a
   * failure deliberately leaves it set so the refetch cannot discard edits.
   */
  const initialisedIdRef = useRef<string | null>(null);
  /**
   * Ids whose DELETE the server already answered in this editor session.
   *
   * A removed row keeps its id in the draft, and the save sequencer reads the
   * draft as what still needs deleting. Without this record a retry re-sends a
   * completed DELETE, the backend answers 404, and every later save aborts at
   * that row. Cleared whenever the draft is re-baselined from the server.
   */
  const settledDeletesRef = useRef<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  // `saving` drives the button; this drives the handler, because two clicks in
  // the same tick both read the same render's `false`.
  const savingRef = useRef(false);

  const form = useForm<editMenuHeaderInput, unknown, editMenuHeaderValues>({
    resolver: zodResolver(editMenuHeaderSchema),
    defaultValues: { name: "" },
    mode: "onChange",
  });

  useEffect(() => {
    if (id) dispatch(getMenu(id));
    return () => {
      dispatch(clearMenu());
    };
  }, [id, dispatch]);

  // The item form decides whether the warehouse (and its recipe) is in this
  // plan. A direct visit here has never loaded it, and `null` reads as "allow".
  useEffect(() => {
    if (currentPlan === null) dispatch(getCurrentPlan());
  }, [currentPlan, dispatch]);

  // Drop the form-level message as soon as the form is valid again.
  useEffect(() => {
    if (form.formState.isValid) setFormError(null);
  }, [form.formState.isValid]);

  const initialise = useCallback(
    (loaded: LoadedMenu) => {
      const next = draftFromMenu(loaded);
      setBaseline(next);
      setDraft(next);
      // `reset` rather than a field-by-field `setValue`: it moves the defaults
      // too, so both this form's `isDirty` and the structural compare keep
      // meaning "different from what the server holds" after a save or a
      // discard.
      form.reset(headerDefaults(loaded));
      // The record belongs to the snapshot it was made against: a fresh
      // server answer re-baselines the draft, so nothing in it is settled
      // any more.
      settledDeletesRef.current = new Set();
      initialisedIdRef.current = loaded.id;
    },
    [form]
  );

  useEffect(() => {
    if (!menu) return;
    // The store can still hold another menu for a moment (a late response,
    // or navigation before this route's request lands): never seed this
    // route's editor from it.
    if (menu.id !== id) return;
    if (initialisedIdRef.current === menu.id) return;
    initialise(menu);
  }, [menu, id, initialise]);

  /**
   * An in-place refresh of the same menu — the whole-menu translation pass is
   * the one that does it — lands as a changed `menu` under the same id. The
   * draft must not be re-baselined (that would discard unsaved edits) and must
   * not be left alone either (it would keep showing the rows from before the
   * pass, and a later save of an edited row would keep carrying them).
   *
   * So the fresh translation rows are adopted where the owner has not written
   * their own, in both the draft and its baseline, and the header form is
   * re-seeded under the same condition: only where its own rows are the ones
   * the baseline already holds.
   */
  useEffect(() => {
    if (!menu || !draft || !baseline) return;
    if (initialisedIdRef.current !== menu.id) return;
    if (savingRef.current) return;
    const adopted = adoptServerTranslations(draft, baseline, menu);
    if (!adopted) return;
    setDraft(adopted.draft);
    setBaseline(adopted.baseline);
    const headerMoved = !translationsEqual(
      adopted.baseline.translations,
      baseline.translations
    );
    if (
      headerMoved &&
      translationsEqual(form.getValues("translations"), baseline.translations)
    ) {
      form.setValue("translations", adopted.baseline.translations);
    }
  }, [menu, draft, baseline, form]);

  /**
   * Ask for the menu once more and adopt the answer as the new baseline.
   *
   * Awaited by a save before it releases its lock: until the refreshed menu is
   * adopted the draft still holds the rows the save just wrote, and unlocking
   * earlier would let a second click re-send them. Adopting here (rather than
   * waiting for the effect) is what makes the await mean "the draft is
   * re-baselined", not "the request was sent".
   */
  const rebaseline = useCallback(async () => {
    // Never refetch or re-pin for a menu the route is not showing: a stale
    // store menu must not become this editor's baseline again (#499).
    if (!menu?.id || menu.id !== id) return;
    initialisedIdRef.current = null;
    try {
      const res = await dispatch(getMenu(menu.id)).unwrap();
      const refreshed = (res?.data ?? null) as LoadedMenu | null;
      if (refreshed) initialise(refreshed);
    } catch {
      // The failure is already in the menu slice (the page renders its error
      // or stale state); the owner's draft stays as it is, pinned to the menu
      // it was built from.
      initialisedIdRef.current = menu.id;
    }
  }, [dispatch, id, initialise, menu?.id]);

  /**
   * Remember one completed DELETE in both halves of the editor state.
   *
   * The draft is what the next save reads for removals, so the settled row has
   * to leave it or the retry re-sends the delete. The baseline loses it too:
   * the server no longer holds it, and keeping it there would read as an
   * unsaved change forever.
   */
  const recordSettledDelete = useCallback((id: string) => {
    settledDeletesRef.current.add(id);
    const settled = settledDeletesRef.current;
    setDraft((live) => (live ? forgetSettledDeletes(live, settled) : live));
    setBaseline((live) => (live ? forgetSettledDeletes(live, settled) : live));
  }, []);

  const draftController = useMemo<DraftController>(
    () => ({
      categories: {
        add: (values: DraftCategoryValues) =>
          setDraft((current) =>
            current
              ? {
                  ...current,
                  categories: [
                    ...current.categories,
                    {
                      key: newDraftKey("category"),
                      name: values.name,
                      image: values.image,
                      translations: values.translations ?? [],
                      items: [],
                    },
                  ],
                }
              : current
          ),
        update: (key, values) =>
          setDraft((current) =>
            current
              ? {
                  ...current,
                  categories: current.categories.map((category) =>
                    category.key === key
                      ? {
                          ...category,
                          name: values.name,
                          // A modal that leaves the picture alone reports no
                          // file. The row keeps the one it had — including a
                          // `File` that has not been sent yet.
                          image: values.image ?? category.image,
                          translations: values.translations ?? [],
                        }
                      : category
                  ),
                }
              : current
          ),
        remove: (key) =>
          setDraft((current) =>
            current
              ? {
                  ...current,
                  categories: current.categories.map((category) =>
                    category.key === key
                      ? { ...category, removed: true }
                      : category
                  ),
                }
              : current
          ),
      },
      items: {
        add: (categoryKey, values: DraftItemValues) =>
          setDraft((current) =>
            current
              ? {
                  ...current,
                  categories: current.categories.map((category) =>
                    category.key === categoryKey
                      ? {
                          ...category,
                          items: [
                            ...category.items,
                            { key: newDraftKey("item"), ...values },
                          ],
                        }
                      : category
                  ),
                }
              : current
          ),
        update: (categoryKey, itemKey, values) =>
          setDraft((current) =>
            current
              ? {
                  ...current,
                  categories: current.categories.map((category) =>
                    category.key === categoryKey
                      ? {
                          ...category,
                          items: category.items.map((item) =>
                            item.key === itemKey
                              ? {
                                  ...item,
                                  ...values,
                                  image: values.image ?? item.image,
                                }
                              : item
                          ),
                        }
                      : category
                  ),
                }
              : current
          ),
        remove: (categoryKey, itemKey) =>
          setDraft((current) =>
            current
              ? {
                  ...current,
                  categories: current.categories.map((category) =>
                    category.key === categoryKey
                      ? {
                          ...category,
                          items: category.items.map((item) =>
                            item.key === itemKey
                              ? { ...item, removed: true }
                              : item
                          ),
                        }
                      : category
                  ),
                }
              : current
          ),
      },
    }),
    []
  );

  const watchedLanguages = form.watch("languages") ?? [DEFAULT_MENU_LANGUAGE];
  const watchedDefault = form.watch("defaultLanguage") ?? DEFAULT_MENU_LANGUAGE;

  // The auto-translate buttons translate from the menu's own default-language
  // text, so they watch the two fields above the editor. `useWatch` rather
  // than `form.watch` in render: the latter re-renders this whole page —
  // category list included — on every keystroke in the name box.
  const watchedName = useWatch({ control: form.control, name: "name" });
  const watchedDescription = useWatch({
    control: form.control,
    name: "description",
  });

  // The default language has to stay one of the enabled languages, or the
  // payload silently swaps it for the first one and the select shows a choice
  // the owner never made.
  useEffect(() => {
    if (!watchedLanguages.includes(watchedDefault)) {
      form.setValue("defaultLanguage", watchedLanguages[0]);
    }
  }, [watchedLanguages, watchedDefault, form]);

  /**
   * The header form's values, subscribed to without re-rendering this page on
   * every keystroke.
   *
   * The save bar and the leave guard both have to know whether anything is
   * unsaved, but the category list does not depend on a keystroke. So the
   * values are kept in a ref and only a *change of the dirty boolean* is a
   * state update: `setDirty` with the same value bails out of the re-render.
   */
  const subscribeHeader = useCallback(
    (onChange: (values: unknown) => void) =>
      form.watch((values) => onChange(values)).unsubscribe,
    [form]
  );

  const headerValuesRef = useRef<unknown>(null);
  const [dirty, setDirty] = useState(false);

  const syncDirty = useCallback(() => {
    const next =
      draft && baseline
        ? isDraftDirty(draft, baseline) ||
          isHeaderDirty(headerValuesRef.current, draft)
        : false;
    setDirty((current) => (current === next ? current : next));
  }, [draft, baseline]);

  useEffect(() => {
    const unsubscribe = subscribeHeader((values) => {
      headerValuesRef.current = values;
      syncDirty();
    });
    syncDirty();
    return unsubscribe;
  }, [subscribeHeader, syncDirty]);

  // Every way out of the editor asks first: internal links, browser
  // back/forward, tab close, and the save bar's own «لغو تغییرات».
  const guard = useUnsavedGuard({ dirty, onDiscard: rebaseline });
  const leaveCopy = leaveDialogCopy(guard.intent);

  /**
   * Check the whole draft before anything is sent.
   *
   * Returns the first Persian message a schema produced, or `null` when the
   * draft can be written. These are the same schemas each form validates with,
   * so a draft row can never reach the wire in a state its own modal would
   * have refused.
   */
  const validateDraft = useCallback((): string | null => {
    const current = draft;
    if (!current) return null;

    for (const category of current.categories) {
      if (category.removed) continue;
      // A gallery path string (#28) validates exactly like a fresh File; only
      // an absent/empty image is "no picture" for the create schema.
      const image =
        category.image instanceof File ||
        (typeof category.image === "string" && category.image !== "")
          ? category.image
          : undefined;
      const translations = categoryTranslations(category.translations);
      const parsed = category.id
        ? updateCategorySchema.safeParse({
            categoryId: category.id,
            name: category.name,
            image,
            translations,
          })
        : cerateCategorySchema.safeParse({
            menuId: menu?.id ?? "",
            name: category.name,
            image,
            translations,
          });
      if (!parsed.success) return firstIssueMessage(parsed.error);

      for (const item of category.items) {
        if (item.removed) continue;
        // A gallery path string (#118) validates like a File: the create
        // schema accepts either, and the update schema accepts either or
        // nothing.
        const itemImage =
          item.image instanceof File || typeof item.image === "string"
            ? item.image
            : undefined;
        const itemParsed = item.id
          ? updateItemSchema.safeParse({
              itemId: item.id,
              name: item.name,
              description: item.description,
              price: item.price,
              available: item.available,
              image: itemImage,
              translations: itemTranslations(item.translations),
            })
          : cerateItemSchema.safeParse({
              categoryId: category.id ?? "",
              name: item.name,
              description: item.description,
              price: item.price,
              available: item.available,
              image: itemImage,
              translations: itemTranslations(item.translations),
            });
        if (!itemParsed.success) return firstIssueMessage(itemParsed.error);
      }
    }
    return null;
  }, [draft, menu?.id]);

  /**
   * Write the whole menu: header, then categories, then the items under them.
   *
   * The order is what makes the ids work. Removals go first, so a row that is
   * replaced by a new one never collides with the id it is about to be given.
   * Creates come before the items under them, because an item needs a stored
   * category id — and the id is recovered from the refreshed menu each create
   * answers with. The sequence stops at the first failure: nothing after it is
   * attempted, the error is reported once, and the draft is left exactly as
   * the owner left it.
   */
  const saveAll = useCallback(async (): Promise<boolean> => {
    if (savingRef.current) return false;
    const current = draft;
    // Never write through a menu the route is not showing: the store can
    // still carry the previous one while this page's request is in flight.
    if (!menu?.id || menu.id !== id || !current || !baseline) return false;

    const headerParse = editMenuHeaderSchema.safeParse(form.getValues());
    if (!headerParse.success) {
      setFormError(FORM_ERROR);
      notifyError(firstIssueMessage(headerParse.error), FORM_ERROR);
      return false;
    }
    const header = headerParse.data;
    const invalid = validateDraft();
    if (invalid) {
      setFormError(FORM_ERROR);
      notifyError(invalid, FORM_ERROR);
      return false;
    }

    const survivors = current.categories.filter(
      (category) => !category.removed
    );
    // The ids the server already knew — the menu, every category and every
    // item — so each create can tell which id is the one it just handed back.
    const knownIds = collectMenuIds(menu);
    /**
     * The id each draft key now answers to.
     *
     * `current` is the snapshot this run started from, so a category created
     * a step ago still has no `id` in it — and the items underneath need one.
     * The map is the run's own answer, while `tagCategory` is the same fact
     * written into the draft so the next run takes the update path.
     */
    const idsByKey = new Map(
      current.categories
        .filter((category) => category.id)
        .map((category) => [category.key, category.id as string])
    );
    // Both a fresh upload and a gallery path are real wire images (#28); an
    // empty/absent value is how the update DTO spells "keep what is stored".
    const imageOf = (image: MenuDraft["image"]) =>
      image instanceof File || (typeof image === "string" && image !== "")
        ? image
        : undefined;
    const tagCategory = (categoryKey: string, id: string) =>
      setDraft((live) =>
        live
          ? {
              ...live,
              categories: live.categories.map((row) =>
                row.key === categoryKey ? { ...row, id } : row
              ),
            }
          : live
      );

    savingRef.current = true;
    setSaving(true);
    setFormError(null);
    let lastMessage: string | undefined;

    try {
      // (b) The header, first: it is the one row with no dependencies.
      if (isHeaderDirty(header, baseline)) {
        const languages = header.languages?.length
          ? header.languages
          : [DEFAULT_MENU_LANGUAGE];
        const defaultLanguage = languages.includes(
          header.defaultLanguage ?? ""
        )
          ? (header.defaultLanguage as string)
          : languages[0];
        // Only an override that actually moved is sent: an omitted field
        // keeps what the backend stores. A reset travels as the `auto`
        // sentinel ("follow the theme", stored as null), so the saved row
        // always matches what the pickers show.
        const accent = normalizeMenuAccent(header.accent);
        const cardStyle = normalizeMenuCardStyle(header.cardStyle);
        const accentChanged =
          accent !== normalizeMenuAccent(baseline.accent);
        const cardStyleChanged =
          cardStyle !== normalizeMenuCardStyle(baseline.cardStyle);
        try {
          const res = await dispatch(
            updateMenu({
              id: menu.id,
              name: header.name,
              // An empty slug means "keep the one the menu already has".
              slug: header.slug?.trim()
                ? header.slug.trim().toLowerCase()
                : undefined,
              theme: header.theme,
              ...(accentChanged
                ? { accent: accent ?? MENU_APPEARANCE_AUTO }
                : {}),
              ...(cardStyleChanged
                ? { cardStyle: cardStyle ?? MENU_APPEARANCE_AUTO }
                : {}),
              description: header.description?.trim()
                ? header.description.trim()
                : undefined,
              languages,
              defaultLanguage,
              translations: header.translations ?? [],
              // Omitted unless a new picture was picked: a File uploads, a
              // gallery path string re-points at a stored asset (#28).
              ...(header.image instanceof File ||
              (typeof header.image === "string" && header.image !== "")
                ? { image: header.image }
                : {}),
            })
          ).unwrap();
          lastMessage = res.message;
        } catch (err) {
          // The header is the one step whose failures name header fields, so
          // it is the one step whose errors belong on the form.
          applyFieldErrors(err, form);
          throw err;
        }
      }

      // (c) Removals. Deleting a category cascades to its items, so an item
      // inside one needs no request of its own. Each success is recorded
      // before the next request: a later failure must not make the retry
      // re-send a DELETE the server already answered.
      for (const category of current.categories) {
        if (!category.removed || !category.id) continue;
        const res = await dispatch(deleteCategory(category.id)).unwrap();
        lastMessage = res.message;
        recordSettledDelete(category.id);
      }

      // (d) Categories that already exist and have moved.
      for (const category of survivors) {
        if (!category.id) continue;
        const base = baseline.categories.find((c) => c.key === category.key);
        if (!categoryChanged(category, base)) continue;
        const res = await dispatch(
          updateCategory({
            categoryId: category.id,
            name: category.name,
            image: imageOf(category.image),
            translations: categoryTranslations(category.translations),
          })
        ).unwrap();
        lastMessage = res.message;
      }

      // (e) New categories.
      for (const category of survivors) {
        if (category.id) continue;
        if (
          !(category.image instanceof File) &&
          !(typeof category.image === "string" && category.image !== "")
        )
          continue;
        const res = await dispatch(
          createCategory({
            menuId: menu.id,
            name: category.name,
            image: category.image,
            translations: categoryTranslations(category.translations),
          })
        ).unwrap();
        lastMessage = res.message;
        // Writing the id back into the draft is what makes a retry after a
        // later failure take the update path instead of creating a second copy
        // of the row.
        const createdId = captureNewId(knownIds, res.data);
        if (createdId) {
          knownIds.add(createdId);
          idsByKey.set(category.key, createdId);
          tagCategory(category.key, createdId);
        }
      }

      // (f) Items, under the ids steps (d) and (e) resolved to.
      for (const category of survivors) {
        const categoryId = category.id ?? idsByKey.get(category.key);
        if (!categoryId) continue;
        const base = baseline.categories.find((c) => c.key === category.key);
        for (const item of category.items) {
          if (item.removed) {
            if (!item.id) continue;
            const res = await dispatch(deleteItem(item.id)).unwrap();
            lastMessage = res.message;
            recordSettledDelete(item.id);
            continue;
          }
          const itemBase = base?.items.find((i) => i.key === item.key);
          if (item.id) {
            if (!itemChanged(item, itemBase)) continue;
            const body: updateItemValues = {
              itemId: item.id,
              name: item.name,
              description: item.description,
              price: item.price,
              available: item.available,
              // A new File uploads, and a gallery path string (#118)
              // re-points the item at an existing asset. Anything else is
              // omitted: that is how the wire spells "keep the picture the
              // backend already has".
              image:
                item.image instanceof File ||
                (typeof item.image === "string" && item.image !== "")
                  ? item.image
                  : undefined,
              translations: itemTranslations(item.translations),
            };
            const res = await dispatch(updateItem({ body })).unwrap();
            lastMessage = res.message;
          } else {
            // A new row needs a picture: a fresh File or a gallery path
            // (#118). Rows without either never reach validation, so this
            // guards the save loop, not the user.
            if (
              !(item.image instanceof File) &&
              !(typeof item.image === "string" && item.image !== "")
            )
              continue;
            const body: cerateItemValues & {
              recipe?: NonNullable<typeof item.recipe>;
            } = {
              categoryId,
              name: item.name,
              description: item.description,
              price: item.price,
              available: item.available,
              image: item.image,
              translations: itemTranslations(item.translations),
              // Only a brand-new row carries one; the create request writes
              // the item and its recipe together.
              ...(item.recipe ? { recipe: item.recipe } : {}),
            };
            const res = await dispatch(createItem({ body })).unwrap();
            lastMessage = res.message;
            const createdId = captureNewId(knownIds, res.data);
            if (createdId) {
              knownIds.add(createdId);
              setDraft((live) =>
                live
                  ? {
                      ...live,
                      categories: live.categories.map((row) =>
                        row.key === category.key
                          ? {
                              ...row,
                              items: row.items.map((child) =>
                                child.key === item.key
                                  ? { ...child, id: createdId }
                                  : child
                              ),
                            }
                          : row
                      ),
                    }
                  : live
              );
            }
          }
        }
      }

      // (g) The server answered with the menu it now holds; read it back and
      // start the next edit from there. The save lock is held until that
      // answer is adopted, so the button cannot come back while the draft
      // still holds the rows this run just wrote.
      notifySuccess(lastMessage, "منو ذخیره شد");
      await rebaseline();
      return true;
    } catch (err) {
      // (h) Stop where it stopped. The refetch refreshes the store for display
      // but the draft and the form are left alone, so nothing the owner typed
      // is lost — and the baseline key stays set, so that refetch cannot
      // overwrite it.
      notifyError(err);
      if (menu?.id) dispatch(getMenu(menu.id));
      return false;
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }, [
    baseline,
    dispatch,
    draft,
    form,
    id,
    menu?.id,
    rebaseline,
    recordSettledDelete,
    validateDraft,
  ]);

  /** The save bar's «ذخیره و خروج»: leave only after the write succeeded. */
  const saveAndExit = useCallback(async () => {
    if (await saveAll()) router.push("/dashboard/menus");
  }, [saveAll, router]);

  const handleDelete = () => {
    // Same route-id defence as saveAll: a stale store menu must never drive
    // a delete for the menu the route is not showing.
    if (!menu?.id || menu.id !== id) return;
    dispatch(deleteMenu(menu.id))
      .unwrap()
      .then((res) => {
        notifySuccess(res.message, "منو حذف شد");
        router.push("/dashboard/menus");
      })
      .catch((err) => {
        notifyError(err);
      })
      .finally(() => setConfirmDelete(false));
  };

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
      <div className="p-6 text-center space-y-4">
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
      <div className="p-6 text-center space-y-4">
        <p className="text-sm text-stone-500 dark:text-stone-400">
          منویی پیدا نشد.
        </p>
        <Button
          type="button"
          variant="default"
          size="sm"
          onClick={() => router.push("/dashboard/menus")}
        >
          بازگشت به لیست منوها
        </Button>
      </div>
    );
  }

  const themeLabel =
    MENU_THEME_OPTIONS.find((t) => t.id === normalizeMenuTheme(menu?.theme))
      ?.label ?? "—";
  // Ordering is a plan capability, not a per-menu switch: the owner badge and
  // the public menu banner answer from the same rule (the shared plan gate).
  // While the plan snapshot loads the badge stays neutral instead of guessing.
  const ordering = orderingBadge(featureGate(currentPlan?.plan.limits, "orders"));

  return (
    <>
      <ConfirmDialog
        isOpen={confirmDelete}
        title="حذف منو"
        description="آیا مطمئن هستید که می‌خواهید این منو را حذف کنید؟"
        confirmText="بله، حذف کن"
        cancelText="لغو"
        pending={pending}
        onConfirm={handleDelete}
        onCancel={() => setConfirmDelete(false)}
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
      <div className="p-4 md:p-8 max-w-5xl mx-auto space-y-6">
        {detailState === "stale" && (
          <StaleNotice onRetry={() => dispatch(getMenu(id))} />
        )}
        <Card>
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-2xl md:text-3xl font-bold text-stone-900 dark:text-stone-100">
                  ویرایش منو
                </h1>
                <Badge tone="info">{themeLabel}</Badge>
                <Badge tone={ordering.tone}>{ordering.label}</Badge>
                {ordering.upgrade && (
                  <Link
                    href="/dashboard/settings/billing"
                    className="inline-flex items-center gap-1 rounded-full border border-ember-500/40 dark:border-ember-300/40 px-2.5 py-0.5 text-xs font-medium text-ember-700 dark:text-ember-100 hover:bg-ember-500/10 dark:hover:bg-ember-500/20 transition-colors motion-reduce:transition-none"
                  >
                    <Sparkles size={12} />
                    ارتقای اشتراک
                  </Link>
                )}
              </div>
              <p className="text-stone-500 dark:text-stone-400 mt-1 text-sm">
                نام، نشانی، ظاهر و آیتم‌های منو را مدیریت کنید.
              </p>
              {menu?.name && (
                <p className="mt-1 text-sm font-semibold text-stone-800 dark:text-stone-100 truncate">
                  {menu.name}
                </p>
              )}
              {menu?.slug && (
                <span
                  dir="ltr"
                  className="block text-xs text-stone-500 dark:text-stone-400 truncate mt-1"
                >
                  /menu/{menu.slug}
                </span>
              )}
            </div>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={() => setConfirmDelete(true)}
              className="shrink-0 gap-2"
            >
              <Trash2 size={16} /> حذف منو
            </Button>
          </div>
        </Card>

        <PublicLinkBox slug={menu?.slug} />

        <TranslateMenuCard disabled={saving} />

        {/*
          The header editor. It has no submit of its own any more: the one
          «ذخیره» at the foot of the page reads it and sends the header
          together with everything below it. The submit handler is only here
          so pressing Enter in a text box does not reload the route.
        */}
        <form
          id="edit-menu-header-form"
          onSubmit={(event) => event.preventDefault()}
          className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6 space-y-4"
        >
          <InputField
            control={form.control}
            name="name"
            label="نام منو"
            placeholder="مثلاً منوی ناهار"
            requirement="required"
          />
          <div>
            <InputField
              control={form.control}
              name="slug"
              label="نشانی اینترنتی"
              placeholder="مثلاً lunch-menu"
              requirement="optional"
              dir="ltr"
            />
            <div className="flex items-center justify-between gap-2 flex-wrap mt-1">
              <p className="text-xs text-stone-500 dark:text-stone-400 min-w-0 flex-1">
                خالی بماند، نشانی فعلی حفظ می‌شود. فقط حروف کوچک انگلیسی، عدد
                و خط تیره.
              </p>
              <button
                type="button"
                onClick={() =>
                  form.setValue("slug", generateShortSlug(), {
                    shouldValidate: true,
                  })
                }
                className="text-xs text-ember-600 dark:text-ember-200 hover:text-ember-700 dark:hover:text-ember-100 transition motion-reduce:transition-none cursor-pointer shrink-0"
              >
                تولید خودکار
              </button>
            </div>
          </div>
          <InputField
            control={form.control}
            name="description"
            label="توضیحات"
            placeholder="توضیح کوتاهی درباره منو"
            requirement="optional"
          />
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
          <ThemeSelectField control={form.control} name="theme" compact />
          <AccentSelectField
            control={form.control}
            name="accent"
            themeName="theme"
            compact
          />
          <CardStyleSelectField
            control={form.control}
            name="cardStyle"
            themeName="theme"
            compact
          />
          <FileUploadField
            control={form.control}
            name="image"
            label="تصویر منو — بدون انتخاب، تصویر قبلی حفظ می‌شود"
            requirement="optional"
            allowGallery
            existingUrl={menu?.image ? getUploadUrl(menu.image) : undefined}
          />
          {formError && (
            <p role="alert" className="text-red-500 text-sm">
              {formError}
            </p>
          )}
        </form>

        {/* The rows come from the draft, which is built in the same commit the
            menu lands — so it is absent for exactly one frame. Rendering it
            empty would flash "no categories yet" at a menu that has them. */}
        {draft && (
          <CategoryList
            nextStep={() => guard.requestLeave("/dashboard/menus")}
            prevStep={() => guard.requestLeave("/dashboard/menus")}
            onExit={guard.requestLeave}
            hideContinue
            draft={draftController}
            draftCategories={draft.categories}
          />
        )}

        <DraftSaveBar
          dirty={dirty}
          saving={saving}
          onSave={saveAll}
          onSaveAndExit={saveAndExit}
          onRequestDiscard={guard.requestDiscard}
        />

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => guard.requestLeave("/dashboard/menus")}
          className="gap-2"
        >
          بازگشت به لیست منوها
          <ArrowRight size={16} />
        </Button>
      </div>
    </>
  );
}
