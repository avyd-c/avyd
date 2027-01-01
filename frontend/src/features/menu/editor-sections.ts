/**
 * Pure helpers for the menu editor sections: searching the menu being
 * edited, describing how complete a language's translations are, and the
 * section dirty math (`menu-editor-dirty.ts`). No React, no Redux — the
 * page and the forms decide what to show from what these return.
 *
 * Prices are deliberately NOT parsed here: `PriceField` +
 * `parseNumericInput` (`libs/price`) is the one live path, and the item
 * schemas carry the wire's `@IsInt() @Min(0)` rule. A second parser here
 * would only pretend to be the behaviour.
 */
import { normalizeSearchText } from "@/libs/search-text";

export { normalizeSearchText };

/* --------------------------------------------------------------- searching */

export interface MenuContentItemLike {
  name: string;
}

export interface MenuContentCategoryLike<
  I extends MenuContentItemLike = MenuContentItemLike,
> {
  name: string;
  items: readonly I[];
}

/**
 * The categories of a menu that survive a search query, narrowed to what
 * matched: a category whose own name matches keeps every item, a category
 * matched only through its items keeps just those. An empty query is the
 * identity — the input itself, so callers can skip re-rendering on it.
 */
export function filterMenuContent<
  I extends MenuContentItemLike,
  C extends MenuContentCategoryLike<I>,
>(categories: readonly C[], query: string): C[] {
  const needle = normalizeSearchText(query);
  if (needle === "") return categories as C[];

  const result: C[] = [];
  for (const category of categories) {
    if (normalizeSearchText(category.name).includes(needle)) {
      result.push(category);
      continue;
    }
    const matched = category.items.filter((item) =>
      normalizeSearchText(item.name).includes(needle)
    );
    if (matched.length > 0) {
      result.push({ ...category, items: matched });
    }
  }
  return result;
}

/* ------------------------------------------------------------- translations */

export type TranslationStatusLabel =
  | "نیاز به تکمیل"
  | "نام ترجمه شده · بدون توضیح"
  | "تکمیل";

export interface TranslationEntryStatusInput {
  name?: string | null;
  description?: string | null;
  /** The default-language description the translation should mirror. */
  sourceDescription?: string | null;
  fields: readonly ("name" | "description")[];
}

const isFilled = (value: string | null | undefined): boolean =>
  (value ?? "").trim().length > 0;

/**
 * How complete one language's translation of one entry is. A missing name
 * always needs work; a missing description needs work only when the source
 * has one — with nothing to translate, a translated name is complete on its
 * own. The default language is the caller's business and never reaches here.
 */
export function translationEntryStatus(
  input: TranslationEntryStatusInput
): TranslationStatusLabel {
  const needsName = input.fields.includes("name");
  const needsDescription = input.fields.includes("description");

  if (needsName && !isFilled(input.name)) return "نیاز به تکمیل";
  if (needsDescription && !isFilled(input.description)) {
    return isFilled(input.sourceDescription)
      ? "نیاز به تکمیل"
      : "نام ترجمه شده · بدون توضیح";
  }
  return "تکمیل";
}

/* --------------------------------------------------------------- coverage */

export interface LanguageCoverageTranslation {
  lang: string;
  name?: string | null;
  description?: string | null;
}

export interface LanguageCoverageNode {
  name?: string | null;
  description?: string | null;
  translations?: readonly LanguageCoverageTranslation[] | null;
}

export type LanguageCoverageItem = LanguageCoverageNode;

export interface LanguageCoverageCategory extends LanguageCoverageNode {
  items?: readonly LanguageCoverageItem[] | null;
}

export interface LanguageCoverageTree extends LanguageCoverageNode {
  defaultLanguage?: string | null;
  categories?: readonly LanguageCoverageCategory[] | null;
}

export interface LanguageCoverage {
  done: number;
  total: number;
}

/**
 * How many of a menu's translatable fields `lang` covers, across the menu,
 * its categories and their items. A description only counts when its source
 * is non-empty — there is nothing to translate otherwise — and the default
 * language covers its own source fields by definition.
 */
export function languageCoverage(
  tree: LanguageCoverageTree | null | undefined,
  lang: string
): LanguageCoverage {
  const coverage: LanguageCoverage = { done: 0, total: 0 };
  if (!tree) return coverage;

  const isDefault = lang === (tree.defaultLanguage ?? "");
  const countNode = (node: LanguageCoverageNode): void => {
    const entry = isDefault
      ? undefined
      : (node.translations ?? []).find((row) => row.lang === lang);

    coverage.total += 1;
    if (isFilled(isDefault ? node.name : entry?.name)) coverage.done += 1;

    if (isFilled(node.description)) {
      coverage.total += 1;
      if (isFilled(isDefault ? node.description : entry?.description)) {
        coverage.done += 1;
      }
    }
  };

  countNode(tree);
  for (const category of tree.categories ?? []) {
    countNode(category);
    for (const item of category.items ?? []) {
      countNode(item);
    }
  }
  return coverage;
}
