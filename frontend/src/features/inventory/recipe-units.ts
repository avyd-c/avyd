/**
 * Which recipe units may be used for which warehouse item — the unit-safety
 * rules behind the recipe forms, kept pure so they can be spec'd without a
 * DOM.
 *
 * The wire knows three families. MASS covers kg/g/mg, VOLUME covers
 * liter/l/ml and COUNT covers pcs/piece/pieces/عدد; the UI only offers
 * kg, g, liter, ml and عدد, so (say) a gram-tracked material may be dosed in
 * grams or kilograms but never in millilitres — the server rejects a
 * cross-family unit with `inventory.unit_mismatch`, and these helpers keep
 * such a row from ever being composed here.
 */
import {
  unitShortLabel,
  type InventoryUnit,
} from "./schemas";

export type RecipeUnitFamily = "MASS" | "VOLUME" | "COUNT";

/** A unit a recipe row may hold: a UI unit, or "" while none is selected. */
export type RecipeDraftUnit = InventoryUnit | "";

/**
 * Every spelling the backend has ever stored for a unit, folded to the one
 * canonical spelling of its family member: "l" is "liter", "piece" and
 * "pieces" are "عدد", and "mg" keeps its own name because it is a real
 * backend unit even though the UI never offers it. Anything else — unset
 * included — is "".
 */
export function normalizeRecipeUnitSpelling(
  unit: string | null | undefined
): InventoryUnit | "mg" | "" {
  if (!unit) return "";
  switch (unit.trim().toLowerCase()) {
    case "kg":
      return "kg";
    case "g":
      return "g";
    case "mg":
      return "mg";
    case "liter":
    case "l":
      return "liter";
    case "ml":
      return "ml";
    case "عدد":
    case "pcs":
    case "piece":
    case "pieces":
      return "عدد";
    default:
      return "";
  }
}

/**
 * The UI unit a stored spelling maps to, or "" when it has none: "mg" and
 * unknown spellings stay unset rather than silently becoming grams, because
 * the quantity next to them was measured in the stored unit.
 */
export function recipeUiUnit(
  unit: string | null | undefined
): RecipeDraftUnit {
  const normalized = normalizeRecipeUnitSpelling(unit);
  return normalized === "mg" ? "" : normalized;
}

/** The family of any unit spelling, or null when it has none. */
export function recipeUnitFamily(
  unit: string | null | undefined
): RecipeUnitFamily | null {
  switch (normalizeRecipeUnitSpelling(unit)) {
    case "kg":
    case "g":
    case "mg":
      return "MASS";
    case "liter":
    case "ml":
      return "VOLUME";
    case "عدد":
      return "COUNT";
    default:
      return null;
  }
}

/** The family of an inventory item's stored base unit, in any spelling. */
export function recipeUnitFamilyForBaseUnit(
  baseUnit: string | null | undefined
): RecipeUnitFamily | null {
  return recipeUnitFamily(baseUnit);
}

/** The UI units a material tracked in `baseUnit` may be dosed in. */
export function compatibleUnitsForBaseUnit(
  baseUnit: string | null | undefined
): InventoryUnit[] {
  switch (recipeUnitFamilyForBaseUnit(baseUnit)) {
    case "MASS":
      return ["g", "kg"];
    case "VOLUME":
      return ["ml", "liter"];
    case "COUNT":
      return ["عدد"];
    default:
      return [];
  }
}

/** Whether `unit` may be used for a material tracked in `baseUnit`. */
export function isRecipeUnitCompatible(
  baseUnit: string | null | undefined,
  unit: string | null | undefined
): boolean {
  const family = recipeUnitFamilyForBaseUnit(baseUnit);
  return family !== null && family === recipeUnitFamily(unit);
}

/**
 * The editable unit that matches an inventory item's stored base unit, so
 * picking «آرد» does not leave the row on grams when the warehouse tracks it
 * in kilograms. `pcs` is the backend spelling of the Persian «عدد». An
 * unknown or missing base unit keeps the legacy grams fallback.
 */
export function unitForBaseUnit(
  baseUnit: string | null | undefined
): InventoryUnit {
  switch (normalizeRecipeUnitSpelling(baseUnit)) {
    case "kg":
      return "kg";
    case "liter":
      return "liter";
    case "ml":
      return "ml";
    case "عدد":
      return "عدد";
    default:
      // "g", "mg" and everything unknown: grams is the old fallback and the
      // closest UI unit to a milligram base.
      return "g";
  }
}

/**
 * The unit a row should carry after its material changes.
 *
 * A compatible previous unit is kept, so a quantity the owner already typed
 * keeps the meaning it was typed in. An incompatible one is never guessed
 * across: with a quantity on the row the unit is unset ("") and the owner
 * picks again, and only while no quantity is typed does the new material's
 * own default unit take over.
 */
export function resolveRecipeUnitAfterMaterialChange(
  previousUnit: string | null | undefined,
  baseUnit: string | null | undefined,
  hasMeaningfulQty = false
): RecipeDraftUnit {
  if (
    previousUnit &&
    isRecipeUnitCompatible(baseUnit, previousUnit)
  ) {
    return recipeUiUnit(previousUnit);
  }
  if (hasMeaningfulQty) return "";
  return unitForBaseUnit(baseUnit);
}

/**
 * The short Persian label of any unit spelling — "گرم" for "g", "عدد" for
 * "pcs", "لیتر" for "l". An unknown spelling is echoed rather than hidden,
 * and an unset unit reads as empty.
 */
export function recipeUnitShortLabel(
  unit: string | null | undefined
): string {
  const normalized = normalizeRecipeUnitSpelling(unit);
  if (normalized === "mg") return "میلی‌گرم";
  if (normalized === "") return unit?.trim() ?? "";
  return unitShortLabel(normalized);
}
