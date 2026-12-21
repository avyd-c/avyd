/**
 * The draft model behind `/dashboard/menus/[id]`.
 *
 * Editing a menu used to persist every row the moment its own modal closed:
 * the header, a category and the items inside it were three separate saves,
 * each with its own button and its own toast, and a half-finished edit could
 * not be walked back. The page now holds the whole menu in memory and writes
 * it in one action — this file is that memory. It holds the draft types, the
 * conversion from a loaded menu, and the structural comparisons the dirty note
 * and the save sequencer run on.
 *
 * Everything here is pure: no React, no Redux, no axios. That is the point —
 * what gets sent is decided by comparing two objects, not by what a component
 * happened to have rendered.
 */
import type { TranslationEntry } from "./languages";
import { DEFAULT_MENU_LANGUAGE } from "./languages";
import { normalizeMenuTheme } from "./themes";
import { normalizeMenuAccent, normalizeMenuCardStyle } from "./appearance";
import type { RecipePayload } from "@/features/inventory/recipe-draft";

/* ------------------------------------------------------------------ keys */

let draftKeySeq = 0;

/**
 * Client key for a row the server has never seen.
 *
 * A server id only exists once a row is persisted, and React needs a stable
 * key from the first render of a brand-new row. A module-level counter next
 * to the clock is enough: the value never leaves the tab, and two rows added
 * in the same millisecond still differ.
 */
export function newDraftKey(prefix: string): string {
  draftKeySeq += 1;
  return `${prefix}-${Date.now().toString(36)}-${draftKeySeq.toString(36)}`;
}

/* ----------------------------------------------------------------- shapes */

/**
 * A row's image is either the upload path the server already stores, or the
 * `File` the owner just picked — which has no path until it is sent. Both
 * halves are ordinary draft values: a path is sent back verbatim to mean
 * "keep", a file means "replace".
 */
export type DraftImage = string | File;

export interface DraftItem {
  key: string;
  /** Absent until the row has been created — the save sequencer fills it in. */
  id?: string;
  name: string;
  description: string;
  price: number;
  available: boolean;
  image?: DraftImage;
  translations: TranslationEntry[];
  /**
   * A recipe collected by the create modal. Only a brand-new row carries one:
   * editing an existing item's recipe is a self-saving action from its row, so
   * the draft never has to hold a stored recipe it did not load.
   */
  recipe?: RecipePayload;
  removed?: boolean;
}

export interface DraftCategory {
  key: string;
  id?: string;
  name: string;
  image?: DraftImage;
  translations: TranslationEntry[];
  items: DraftItem[];
  removed?: boolean;
}

export interface MenuDraft {
  name: string;
  slug: string;
  description: string;
  theme: string;
  accent: string | null;
  cardStyle: string | null;
  languages: string[];
  defaultLanguage: string;
  translations: TranslationEntry[];
  image?: DraftImage;
  categories: DraftCategory[];
}

/** What a category modal hands back: the row without its bookkeeping. */
export type DraftCategoryValues = Omit<
  DraftCategory,
  "key" | "id" | "removed" | "items"
>;

/** What an item modal hands back: the row without its bookkeeping. */
export type DraftItemValues = Omit<DraftItem, "key" | "id" | "removed">;

/* ------------------------------------------------------------- controller */

/**
 * What the row components are allowed to do to a draft.
 *
 * The page owns the draft; a row only calls back. The page hands the whole
 * controller down or hands down nothing — with no `draft` prop every one of
 * these components keeps saving each row itself, which is what the creation
 * wizard still wants.
 */
export interface DraftController {
  categories: {
    add: (values: DraftCategoryValues) => void;
    update: (key: string, values: DraftCategoryValues) => void;
    remove: (key: string) => void;
  };
  items: {
    add: (categoryKey: string, values: DraftItemValues) => void;
    update: (
      categoryKey: string,
      itemKey: string,
      values: DraftItemValues
    ) => void;
    remove: (categoryKey: string, itemKey: string) => void;
  };
}

/* --------------------------------------------------------- loaded  shapes */

/**
 * The menu as `GET /menu/:id` returns it, described only by what the editor
 * reads. `image` is optional on an item: it is the locked wire field name
 * (`categories[].items[].image`), and a menu read before an item image was
 * chosen carries none.
 */
export interface LoadedItem {
  id: string;
  name: string;
  description: string;
  price: number;
  available: boolean;
  image?: string;
  translations?: TranslationEntry[];
}

export interface LoadedCategory {
  id: string;
  name: string;
  image: string;
  translations?: TranslationEntry[];
  items: LoadedItem[];
}

export interface LoadedMenu {
  id: string;
  name: string;
  slug: string;
  theme: string;
  accent?: string | null;
  cardStyle?: string | null;
  description: string;
  languages: string[];
  defaultLanguage: string;
  translations?: TranslationEntry[];
  image?: string;
  categories: LoadedCategory[];
}

/* ------------------------------------------------------------------ rows */

/**
 * A category or item as the row components render it.
 *
 * `key` and `id` are both optional because the same component draws a row the
 * server knows (an id, no key) and a row the owner just added in the editor (a
 * key, no id) — `CategoryList` hands down whichever it has.
 */
export interface ItemRow {
  key?: string;
  id?: string;
  name: string;
  description: string;
  price: number;
  available: boolean;
  image?: DraftImage;
  translations?: TranslationEntry[];
  /** Carried by an unsaved row so reopening its modal keeps the recipe. */
  recipe?: RecipePayload;
}

export interface CategoryRow {
  key?: string;
  id?: string;
  name: string;
  image?: DraftImage;
  translations?: TranslationEntry[];
  items: ItemRow[];
}

/** One loaded item normalised for the row components. */
export function loadedItemToRow(item: LoadedItem): ItemRow {
  return {
    id: item.id,
    name: item.name,
    description: item.description,
    price: item.price,
    available: item.available,
    image: item.image ?? "",
    translations: item.translations,
  };
}

/** One loaded category normalised for the row components. */
export function loadedCategoryToRow(category: LoadedCategory): CategoryRow {
  return {
    id: category.id,
    name: category.name,
    image: category.image,
    translations: category.translations,
    items: (category.items ?? []).map(loadedItemToRow),
  };
}

/** One draft item normalised for the row components. */
export function draftItemToRow(item: DraftItem): ItemRow {
  return {
    key: item.key,
    id: item.id,
    name: item.name,
    description: item.description,
    price: item.price,
    available: item.available,
    image: item.image,
    translations: item.translations,
    recipe: item.recipe,
  };
}

/** One draft category normalised for the row components. */
export function draftCategoryToRow(category: DraftCategory): CategoryRow {
  return {
    key: category.key,
    id: category.id,
    name: category.name,
    image: category.image,
    translations: category.translations,
    items: category.items.filter((item) => !item.removed).map(draftItemToRow),
  };
}

/* --------------------------------------------------------- draft building */

/**
 * Convert a loaded menu into the draft the page edits.
 *
 * The header half is written the way the header form is defaulted from it, not
 * the way the wire happens to spell an empty value: a menu stored with no
 * languages would otherwise leave the page permanently dirty, because the form
 * falls back to Persian where the draft kept the empty list.
 */
export function draftFromMenu(menu: LoadedMenu): MenuDraft {
  return {
    name: menu.name,
    slug: menu.slug ?? "",
    description: menu.description ?? "",
    theme: normalizeMenuTheme(menu.theme),
    // Unknown/blank wire values read as "the theme decides", exactly like null.
    accent: normalizeMenuAccent(menu.accent),
    cardStyle: normalizeMenuCardStyle(menu.cardStyle),
    languages: menu.languages?.length ? menu.languages : [DEFAULT_MENU_LANGUAGE],
    defaultLanguage: menu.defaultLanguage || DEFAULT_MENU_LANGUAGE,
    translations: menu.translations ?? [],
    image: menu.image ?? "",
    categories: (menu.categories ?? []).map((category) => ({
      key: category.id,
      id: category.id,
      name: category.name,
      image: category.image ?? "",
      translations: category.translations ?? [],
      items: (category.items ?? []).map((item) => ({
        key: item.id,
        id: item.id,
        name: item.name,
        description: item.description ?? "",
        price: item.price ?? 0,
        available: item.available ?? true,
        image: item.image ?? "",
        translations: item.translations ?? [],
      })),
    })),
  };
}

/* ------------------------------------------------------------ comparisons */

const sameStrings = (a: string[], b: string[]) =>
  a.length === b.length && a.every((value, i) => value === b[i]);

export const translationsEqual = (
  a: TranslationEntry[] | undefined,
  b: TranslationEntry[] | undefined
) => {
  const left = a ?? [];
  const right = b ?? [];
  return (
    left.length === right.length &&
    left.every((entry, i) => {
      const other = right[i];
      return (
        !!other &&
        entry.lang === other.lang &&
        (entry.name ?? "") === (other.name ?? "") &&
        (entry.description ?? "") === (other.description ?? "")
      );
    })
  );
};

/**
 * Has this row's image been replaced?
 *
 * A `File` is by definition new — picking one is the act of replacing the
 * stored path — so any `File` side counts as changed even against itself. Two
 * path strings compare by value: an empty string and `undefined` are the same
 * "no image", which is how the wire spells it.
 */
const imageChanged = (a?: DraftImage, b?: DraftImage) => {
  if (a instanceof File || b instanceof File) return true;
  return (a ?? "") !== (b ?? "");
};

/**
 * Is this draft different from the state it was loaded in?
 *
 * A category the baseline has and the draft does not counts too: a row is
 * flagged `removed` rather than spliced out, but an edit that ever drops one
 * outright must still read as unsaved.
 */
export function isDraftDirty(draft: MenuDraft, baseline: MenuDraft): boolean {
  return (
    draft.categories.some((category) =>
      categoryDirty(
        category,
        baseline.categories.find((c) => c.key === category.key)
      )
    ) ||
    baseline.categories.some(
      (category) => !draft.categories.some((c) => c.key === category.key)
    )
  );
}

/**
 * Has this category's own row changed — does an `updateCategory` earn its
 * request? Its items are not consulted: an item edit is sent as an
 * `updateItem`, and re-sending the category for it would be a wasted write.
 */
export function categoryChanged(
  category: DraftCategory,
  baseline?: DraftCategory
): boolean {
  if (category.removed) return false;
  if (!baseline) return true;
  if (category.name !== baseline.name) return true;
  if (!translationsEqual(category.translations, baseline.translations)) {
    return true;
  }
  return imageChanged(category.image, baseline.image);
}

/**
 * Is this category still an unsaved change — its own fields, or anything under
 * it? A row flagged for removal is one: it is pending, even though no write
 * will ever be sent for it.
 */
export function categoryDirty(
  category: DraftCategory,
  baseline?: DraftCategory
): boolean {
  if (category.removed) return Boolean(category.id) || Boolean(baseline);
  if (categoryChanged(category, baseline)) return true;
  const base = baseline?.items ?? [];
  return (
    category.items.some(
      (item) => itemDirty(item, base.find((i) => i.key === item.key))
    ) || base.some((item) => !category.items.some((i) => i.key === item.key))
  );
}

/**
 * Has this item changed — does an `updateItem` earn its request?
 *
 * An item whose image is a bare path equal to the baseline's is unchanged, and
 * that path must not be sent back as if it were an edit: the wire spells "keep
 * the stored image" as an omitted field, and only a `File` means "replace".
 */
export function itemChanged(item: DraftItem, baseline?: DraftItem): boolean {
  if (item.removed) return false;
  if (!baseline) return true;
  if (item.name !== baseline.name) return true;
  if (item.description !== baseline.description) return true;
  if (item.price !== baseline.price) return true;
  if (item.available !== baseline.available) return true;
  if (!translationsEqual(item.translations, baseline.translations)) {
    return true;
  }
  return imageChanged(item.image, baseline.image);
}

/** Is this item still an unsaved change — edited, new, or flagged for removal? */
export function itemDirty(item: DraftItem, baseline?: DraftItem): boolean {
  if (item.removed) return Boolean(item.id) || Boolean(baseline);
  return itemChanged(item, baseline);
}

/**
 * Adopt one in-place refresh of the server's translation rows.
 *
 * A whole-menu translation pass answers with the refreshed tree under the same
 * menu id, so it arrives as a *changed* `menu` while the owner may be
 * mid-edit. Re-baselining then would throw the unsaved edits away, and leaving
 * the draft alone would keep showing — and keep carrying into the next save —
 * the rows from before the pass.
 *
 * So the fresh rows are adopted per row, and only where the owner has not
 * already written their own: an untouched row takes the server's rows in both
 * the draft and its baseline. That keeps it clean, so no write is ever sent for
 * it and the pass's output cannot be overwritten. A row the owner did edit
 * keeps their rows and its old baseline, so it stays dirty and their edit is
 * what gets sent. The header follows the same rule.
 *
 * Returns `null` when there is nothing to adopt, so a caller can skip the state
 * write instead of re-rendering on every response.
 */
export function adoptServerTranslations(
  draft: MenuDraft,
  baseline: MenuDraft,
  loaded: LoadedMenu
): { draft: MenuDraft; baseline: MenuDraft } | null {
  const server = new Map(
    (loaded.categories ?? []).map((category) => [category.id, category])
  );
  let changed = false;

  /**
   * The rows both halves should now hold, or `null` to leave them alone: the
   * row is new (no baseline), the owner has pending rows of their own, or the
   * server's rows are the ones already there.
   */
  const adopt = (
    draftRows: TranslationEntry[],
    baseRows: TranslationEntry[] | undefined,
    freshRows: TranslationEntry[] | undefined
  ): TranslationEntry[] | null => {
    if (!freshRows || !baseRows) return null;
    if (!translationsEqual(draftRows, baseRows)) return null;
    if (translationsEqual(baseRows, freshRows)) return null;
    changed = true;
    return freshRows;
  };

  const draftCategories = draft.categories.map((category) => {
    const base = baseline.categories.find((c) => c.key === category.key);
    const serverCategory = category.id ? server.get(category.id) : undefined;
    const head = adopt(
      category.translations,
      base?.translations,
      serverCategory?.translations
    );
    const items = category.items.map((item) => {
      const itemBase = base?.items.find((i) => i.key === item.key);
      const serverItem = serverCategory?.items?.find((i) => i.id === item.id);
      const rows = adopt(
        item.translations,
        itemBase?.translations,
        serverItem?.translations
      );
      return rows ? { ...item, translations: rows } : item;
    });
    if (!head && items.every((item, i) => item === category.items[i])) {
      return category;
    }
    return { ...category, ...(head ? { translations: head } : {}), items };
  });

  // The baseline keeps every row it already has — including rows the draft has
  // dropped, which are how "an edit removed this row" is still spelled dirty —
  // and only the rows both halves share can move.
  const baselineCategories = baseline.categories.map((base) => {
    const category = draft.categories.find((c) => c.key === base.key);
    if (!category) return base;
    const serverCategory = category.id ? server.get(category.id) : undefined;
    const head = adopt(
      category.translations,
      base.translations,
      serverCategory?.translations
    );
    const items = base.items.map((itemBase) => {
      const item = category.items.find((i) => i.key === itemBase.key);
      if (!item) return itemBase;
      const serverItem = serverCategory?.items?.find((i) => i.id === item.id);
      const rows = adopt(
        item.translations,
        itemBase.translations,
        serverItem?.translations
      );
      return rows ? { ...itemBase, translations: rows } : itemBase;
    });
    if (!head && items.every((item, i) => item === base.items[i])) return base;
    return { ...base, ...(head ? { translations: head } : {}), items };
  });

  const header = adopt(draft.translations, baseline.translations, loaded.translations);

  if (!changed) return null;
  return {
    draft: {
      ...draft,
      ...(header ? { translations: header } : {}),
      categories: draftCategories,
    },
    baseline: {
      ...baseline,
      ...(header ? { translations: header } : {}),
      categories: baselineCategories,
    },
  };
}

/**
 * Have the header fields moved off the state they were loaded in?
 *
 * `values` is whatever the header form currently holds. The image is the one
 * field with no "current value" in the form: it holds either a `File` the
 * owner just uploaded or a gallery path string (#28) — both are new pictures,
 * while `""` means none was picked.
 */
export function isHeaderDirty(values: unknown, baseline: MenuDraft): boolean {
  if (!values || typeof values !== "object") return false;
  const header = values as Partial<MenuDraft>;
  if ((header.name ?? "") !== baseline.name) return true;
  // An emptied slug box means "keep the current one": the save omits the
  // field, so the empty box is not a change worth reporting.
  const slug = (header.slug ?? "").trim().toLowerCase();
  if (slug && slug !== baseline.slug) return true;
  if ((header.description ?? "") !== baseline.description) return true;
  if ((header.theme ?? "") !== baseline.theme) return true;
  // `null`, `""` and an unknown id all mean "the theme decides", so they are
  // compared after the same normalization and never read as an edit.
  if (
    normalizeMenuAccent(header.accent) !== normalizeMenuAccent(baseline.accent)
  ) {
    return true;
  }
  if (
    normalizeMenuCardStyle(header.cardStyle) !==
    normalizeMenuCardStyle(baseline.cardStyle)
  ) {
    return true;
  }
  if ((header.defaultLanguage ?? "") !== baseline.defaultLanguage) return true;
  if (!sameStrings(header.languages ?? [], baseline.languages)) return true;
  if (!translationsEqual(header.translations, baseline.translations)) {
    return true;
  }
  return (
    header.image instanceof File ||
    (typeof header.image === "string" && header.image !== "")
  );
}

/* ---------------------------------------------------------------- helpers */

/**
 * A row's translations in the shape `categoryTranslationSchema` parses to.
 *
 * A draft row stores the looser `TranslationEntry`, because the translation
 * editor needs the optional `description` a category never fills in. A write
 * wants the exact parsed shape, and this is where the two meet.
 */
export const categoryTranslations = (entries: TranslationEntry[]) =>
  entries.map((entry) => ({ lang: entry.lang, name: entry.name ?? "" }));

/** {@link categoryTranslations} for an item, which carries a description too. */
export const itemTranslations = (entries: TranslationEntry[]) =>
  entries.map((entry) => ({
    lang: entry.lang,
    name: entry.name ?? "",
    description: entry.description ?? "",
  }));

/**
 * Every id a menu payload carries, at any depth.
 *
 * The create calls answer with the whole refreshed tree, so the ids known
 * before a create have to cover every id-bearing node of that tree — the menu
 * itself, every category and every item, and any other node the payload grows
 * later. Seeding only with category ids made the first existing item look like
 * the id a create had just handed back.
 */
export function collectMenuIds(menu: unknown): Set<string> {
  const ids = new Set<string>();
  const visit = (node: unknown): void => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const child of node) visit(child);
      return;
    }
    const id = (node as Record<string, unknown>).id;
    if (typeof id === "string" && id) ids.add(id);
    for (const child of Object.values(node)) visit(child);
  };
  visit(menu);
  return ids;
}

/**
 * The id the server gave the row a create call just added.
 *
 * `POST /category/create` and `POST /item/create` answer with the whole
 * refreshed menu, and the row that was just created is the one whose id was not
 * in the set known before the call. The caller needs it twice over: every item
 * under a brand-new category needs its `categoryId`, and writing the id back
 * into the draft is what makes a retried save take the update path instead of
 * creating a second copy of the row.
 *
 * Exactly one new id is required: a create adds one row, so a different answer
 * means the payload does not identify the created row and guessing one could
 * overwrite an existing item's identity.
 */
export function captureNewId(
  known: Set<string>,
  menu: unknown
): string | undefined {
  const added = [...collectMenuIds(menu)].filter((id) => !known.has(id));
  return added.length === 1 ? added[0] : undefined;
}

/* ------------------------------------------------------ delete bookkeeping */

/**
 * The ids whose DELETE the server already answered.
 *
 * The save sequencer reads the draft as the list of what still needs deleting,
 * but a removed row keeps its id after its delete succeeded. Without a record
 * of the completed deletes a retry (a second click, or a save that failed on a
 * later request) re-sends them, the backend answers 404 for the now-missing
 * row, and every later save aborts at the same place. The record is scoped to
 * one loaded snapshot: it is cleared whenever the draft is re-baselined from
 * the server.
 */
export type SettledDeletes = ReadonlySet<string>;

/**
 * Drop the rows whose delete was settled from a draft.
 *
 * Only ids in `settled` are dropped: a failed delete adds nothing to the set,
 * so its row keeps its id and the next run still sends it (and the first 404
 * stays reportable). Every other row is returned as it was, edits included.
 *
 * Applied to both halves of the editor state: the server no longer holds the
 * row, so keeping it in the draft would re-send the delete, and keeping it in
 * the baseline would keep the editor dirty forever.
 */
export function forgetSettledDeletes(
  draft: MenuDraft,
  settled: SettledDeletes
): MenuDraft {
  if (settled.size === 0) return draft;
  return {
    ...draft,
    categories: draft.categories
      .filter((category) => !(category.id && settled.has(category.id)))
      .map((category) => {
        const items = category.items.filter(
          (item) => !(item.id && settled.has(item.id))
        );
        return items.length === category.items.length
          ? category
          : { ...category, items };
      }),
  };
}

/**
 * The first Persian message a zod schema produced.
 *
 * The whole draft is validated before anything is sent, and the owner sees one
 * message about one field rather than a wall of them.
 */
export function firstIssueMessage(error: unknown): string {
  const issues = (error as { issues?: { message?: string }[] })?.issues;
  return issues?.[0]?.message ?? "مقادیر واردشده معتبر نیستند.";
}
