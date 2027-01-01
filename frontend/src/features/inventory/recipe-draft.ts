/**
 * The recipe half of an item form, kept as a pure value.
 *
 * An owner defines a recipe in the same form that creates the item, so the
 * draft has to survive every keystroke without a nested `useForm`. Quantities
 * stay text while the user types (a Persian keyboard may produce ۱۵۰ and a
 * half-typed value must not snap to zero) and are parsed once, on submit.
 *
 * A row's unit may be "" while none is selected yet — after adding a row, or
 * after switching its material to one the previous unit does not fit. Such a
 * row (and a stored row whose unit belongs to another family) is an error,
 * never a silent conversion: `recipeDraftRowErrors` names it per row and the
 * payload is only built once every row is clean.
 */
import {
  isRecipeUnitCompatible,
  recipeUiUnit,
  recipeUnitShortLabel,
  type RecipeDraftUnit,
} from "./recipe-units";
import { formatNumber, parseNumericInput } from "@/libs/price";

export type { RecipeDraftUnit };

export interface RecipeIngredientDraft {
  inventoryItemId: string;
  qty: string;
  unit: RecipeDraftUnit;
  notes: string;
}

export interface RecipeDraft {
  ingredients: RecipeIngredientDraft[];
  notes: string;
}

/** The JSON-safe shape that travels inside an item create/update body. */
export interface RecipePayload {
  ingredients: {
    inventoryItemId: string;
    qty: number;
    unit: string;
    notes?: string;
  }[];
  notes?: string;
}

/** What `GET /recipe/menu-item/:id` returns on the inventory slice. */
export interface WireRecipe {
  ingredients?: {
    inventoryItemId: string;
    qty: number;
    unit: string;
    notes?: string;
  }[];
  notes?: string;
}

/** The warehouse items the row checks run against, keyed by id. */
export type RecipeItemsById =
  | ReadonlyMap<string, { baseUnit: string }>
  | Record<string, { baseUnit: string }>;

export { unitForBaseUnit } from "./recipe-units";

export const emptyRecipeDraft = (): RecipeDraft => ({
  ingredients: [],
  notes: "",
});

export const newRecipeIngredient = (): RecipeIngredientDraft => ({
  inventoryItemId: "",
  qty: "",
  unit: "",
  notes: "",
});

/**
 * The wire unit in its editable spelling: legacy "pcs"/"piece"/"l" fold to
 * "عدد"/"liter", and a spelling the UI cannot offer ("mg", unknown) stays
 * unset instead of being rebased onto grams.
 */
const toUnit = (unit: string | undefined): RecipeDraftUnit =>
  recipeUiUnit(unit);

/** Turn the stored recipe into the editable draft, or an empty one. */
export function recipeFromWire(recipe: WireRecipe | null | undefined): RecipeDraft {
  if (!recipe?.ingredients?.length) return emptyRecipeDraft();
  return {
    ingredients: recipe.ingredients.map((ingredient) => ({
      inventoryItemId: ingredient.inventoryItemId,
      qty: String(ingredient.qty ?? ""),
      unit: toUnit(ingredient.unit),
      notes: ingredient.notes ?? "",
    })),
    notes: recipe.notes ?? "",
  };
}

export function isRecipeDraftEmpty(draft: RecipeDraft): boolean {
  return draft.ingredients.length === 0;
}

function lookupItem(
  itemsById: RecipeItemsById,
  id: string
): { baseUnit: string } | undefined {
  if (itemsById instanceof Map) return itemsById.get(id);
  const record = itemsById as Record<string, { baseUnit: string }>;
  return Object.prototype.hasOwnProperty.call(record, id)
    ? record[id]
    : undefined;
}

/**
 * The problem with each row, or `null` for a row that is ready to send.
 *
 * Priority per row: a missing material (none selected, or one the warehouse
 * no longer has), then a quantity that is not positive, then an unset unit,
 * then a unit from another family than the material's base unit. A legacy
 * row stored with an incompatible unit keeps its typed quantity untouched —
 * only the message says it cannot be saved as it stands.
 */
export function recipeDraftRowErrors(
  draft: RecipeDraft,
  itemsById: RecipeItemsById
): (string | null)[] {
  return draft.ingredients.map((ingredient, index) => {
    const row = formatNumber(index + 1);
    const item =
      ingredient.inventoryItemId &&
      lookupItem(itemsById, ingredient.inventoryItemId);
    if (!ingredient.inventoryItemId || !item) {
      return `ماده اولیه ردیف ${row} را انتخاب کنید.`;
    }
    // `parseNumericInput` turns empty and unparsable text into 0, which is
    // exactly the value this rule rejects.
    if (parseNumericInput(ingredient.qty) <= 0) {
      return `مقدار ردیف ${row} باید بزرگ‌تر از صفر باشد.`;
    }
    if (!ingredient.unit) {
      return `واحد ردیف ${row} را انتخاب کنید`;
    }
    if (!isRecipeUnitCompatible(item.baseUnit, ingredient.unit)) {
      return `${recipeUnitShortLabel(ingredient.unit)} برای این ماده مجاز نیست؛ واحد دیگری انتخاب کنید یا ماده را تغییر دهید`;
    }
    return null;
  });
}

/**
 * The first problem that would make the server reject the recipe, or `null`.
 * Rows are trimmed only after this check, so a whitespace ingredient is an
 * error rather than an empty id on the wire.
 *
 * Without `itemsById` only the checks that need no warehouse lookup run
 * (missing material, quantity, unset unit); pass the items to also catch a
 * unit from the wrong family before anything is sent.
 */
export function recipeDraftError(
  draft: RecipeDraft,
  itemsById?: RecipeItemsById
): string | null {
  if (!draft.ingredients.length) return null;
  if (itemsById) {
    return recipeDraftRowErrors(draft, itemsById).find((error) => error) ?? null;
  }
  for (const [index, ingredient] of draft.ingredients.entries()) {
    const row = formatNumber(index + 1);
    if (!ingredient.inventoryItemId) {
      return `ماده اولیه ردیف ${row} را انتخاب کنید.`;
    }
    if (parseNumericInput(ingredient.qty) <= 0) {
      return `مقدار ردیف ${row} باید بزرگ‌تر از صفر باشد.`;
    }
    if (!ingredient.unit) {
      return `واحد ردیف ${row} را انتخاب کنید`;
    }
  }
  return null;
}

/**
 * The wire body, or `undefined` when the owner left the recipe section empty.
 *
 * Undefined is meaningful on an item update: the backend treats an omitted
 * recipe as "keep the stored one", so an edit that never opened the section
 * does not create a new version.
 *
 * Callers must check `recipeDraftRowErrors` first — a row with an unset (or
 * family-incompatible) unit must never reach the wire. An unset unit yields
 * `undefined` here as a last guard; compatibility needs the warehouse items,
 * which this pure mapping does not carry.
 */
export function toRecipePayload(draft: RecipeDraft): RecipePayload | undefined {
  if (isRecipeDraftEmpty(draft)) return undefined;
  if (draft.ingredients.some((ingredient) => !ingredient.unit)) return undefined;
  const notes = draft.notes.trim();
  return {
    ingredients: draft.ingredients.map((ingredient) => {
      const notesLine = ingredient.notes.trim();
      return {
        inventoryItemId: ingredient.inventoryItemId,
        qty: parseNumericInput(ingredient.qty),
        unit: ingredient.unit,
        ...(notesLine ? { notes: notesLine } : {}),
      };
    }),
    ...(notes ? { notes } : {}),
  };
}

/**
 * Do two drafts describe the same recipe? Used to avoid sending an unchanged
 * recipe on an item edit and minting a version nobody asked for.
 */
export function recipeDraftsEqual(a: RecipeDraft, b: RecipeDraft): boolean {
  if (a.notes.trim() !== b.notes.trim()) return false;
  if (a.ingredients.length !== b.ingredients.length) return false;
  return a.ingredients.every((ingredient, index) => {
    const other = b.ingredients[index];
    return (
      !!other &&
      ingredient.inventoryItemId === other.inventoryItemId &&
      ingredient.unit === other.unit &&
      parseNumericInput(ingredient.qty) === parseNumericInput(other.qty) &&
      ingredient.notes.trim() === other.notes.trim()
    );
  });
}
