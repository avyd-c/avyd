/**
 * The recipe half of an item form, kept as a pure value.
 *
 * An owner defines a recipe in the same form that creates the item, so the
 * draft has to survive every keystroke without a nested `useForm`. Quantities
 * stay text while the user types (a Persian keyboard may produce ۱۵۰ and a
 * half-typed value must not snap to zero) and are parsed once, on submit.
 */
import { INVENTORY_UNITS, type InventoryUnit } from "./schemas";
import { formatNumber, parseNumericInput } from "@/libs/price";

export interface RecipeIngredientDraft {
  inventoryItemId: string;
  qty: string;
  unit: InventoryUnit;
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

export const emptyRecipeDraft = (): RecipeDraft => ({
  ingredients: [],
  notes: "",
});

export const newRecipeIngredient = (): RecipeIngredientDraft => ({
  inventoryItemId: "",
  qty: "",
  unit: "g",
  notes: "",
});

/**
 * The editable unit that matches an inventory item's stored base unit, so
 * picking «آرد» does not leave the row on grams when the warehouse tracks it
 * in kilograms. `pcs` is the backend spelling of the Persian «عدد».
 */
export function unitForBaseUnit(baseUnit: string | undefined): InventoryUnit {
  if (baseUnit === "kg") return "kg";
  if (baseUnit === "liter") return "liter";
  if (baseUnit === "ml") return "ml";
  if (baseUnit === "pcs") return "عدد";
  return "g";
}

const toUnit = (unit: string | undefined): InventoryUnit =>
  unit === "pcs"
    ? "عدد"
    : INVENTORY_UNITS.includes(unit as InventoryUnit)
      ? (unit as InventoryUnit)
      : "g";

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

/**
 * The first problem that would make the server reject the recipe, or `null`.
 * Rows are trimmed only after this check, so a whitespace ingredient is an
 * error rather than an empty id on the wire.
 */
export function recipeDraftError(draft: RecipeDraft): string | null {
  if (!draft.ingredients.length) return null;
  for (const [index, ingredient] of draft.ingredients.entries()) {
    const row = formatNumber(index + 1);
    if (!ingredient.inventoryItemId) {
      return `ماده اولیه ردیف ${row} را انتخاب کنید.`;
    }
    // `parseNumericInput` turns empty and unparsable text into 0, which is
    // exactly the value this rule rejects.
    if (parseNumericInput(ingredient.qty) <= 0) {
      return `مقدار ردیف ${row} باید بزرگ‌تر از صفر باشد.`;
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
 */
export function toRecipePayload(draft: RecipeDraft): RecipePayload | undefined {
  if (isRecipeDraftEmpty(draft)) return undefined;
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
