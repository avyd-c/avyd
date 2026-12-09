import { describe, it, expect } from "vitest";
import {
  emptyRecipeDraft,
  isRecipeDraftEmpty,
  recipeDraftError,
  recipeDraftsEqual,
  recipeFromWire,
  toRecipePayload,
  unitForBaseUnit,
  type RecipeDraft,
} from "./recipe-draft";

/**
 * The recipe draft is what the item form carries between keystrokes. Its two
 * load-bearing rules: an empty draft must become `undefined` (so an item edit
 * does not mint a recipe version nobody asked for), and a half-typed quantity
 * must never reach the wire as NaN.
 */

const draft = (overrides: Partial<RecipeDraft> = {}): RecipeDraft => ({
  ingredients: [
    { inventoryItemId: "item-1", qty: "۱۵۰", unit: "g", notes: " رنده‌شده " },
  ],
  notes: "  ",
  ...overrides,
});

describe("isRecipeDraftEmpty", () => {
  it("is empty with no ingredient rows", () => {
    expect(isRecipeDraftEmpty(emptyRecipeDraft())).toBe(true);
  });

  it("is not empty once a row exists, even when the row is still blank", () => {
    expect(
      isRecipeDraftEmpty({
        ingredients: [
          { inventoryItemId: "", qty: "", unit: "g", notes: "" },
        ],
        notes: "",
      })
    ).toBe(false);
  });
});

describe("recipeFromWire", () => {
  it("maps a stored recipe and normalises the legacy pcs unit", () => {
    expect(
      recipeFromWire({
        ingredients: [
          { inventoryItemId: "a", qty: 2, unit: "pcs", notes: "x" },
          { inventoryItemId: "b", qty: 10, unit: "ml" },
        ],
        notes: "n",
      })
    ).toEqual({
      ingredients: [
        { inventoryItemId: "a", qty: "2", unit: "عدد", notes: "x" },
        { inventoryItemId: "b", qty: "10", unit: "ml", notes: "" },
      ],
      notes: "n",
    });
  });

  it("returns an empty draft for a missing recipe", () => {
    expect(recipeFromWire(null)).toEqual(emptyRecipeDraft());
    expect(recipeFromWire(undefined)).toEqual(emptyRecipeDraft());
  });
});

describe("unitForBaseUnit", () => {
  it("maps the warehouse's base units to the editable units", () => {
    expect(unitForBaseUnit("g")).toBe("g");
    expect(unitForBaseUnit("kg")).toBe("kg");
    expect(unitForBaseUnit("ml")).toBe("ml");
    expect(unitForBaseUnit("liter")).toBe("liter");
    expect(unitForBaseUnit("pcs")).toBe("عدد");
  });

  it("falls back to grams for an unknown or missing unit", () => {
    expect(unitForBaseUnit(undefined)).toBe("g");
    expect(unitForBaseUnit("ton")).toBe("g");
  });
});

describe("recipeDraftError", () => {
  it("does not complain about an empty recipe", () => {
    expect(recipeDraftError(emptyRecipeDraft())).toBeNull();
  });

  it("names the row whose ingredient is not selected", () => {
    expect(
      recipeDraftError({
        ingredients: [
          { inventoryItemId: "", qty: "1", unit: "g", notes: "" },
        ],
        notes: "",
      })
    ).toContain("ردیف ۱");
  });

  it("rejects a zero, negative, or unparsable quantity", () => {
    for (const qty of ["0", "-2", "", "abc"]) {
      expect(
        recipeDraftError({
          ingredients: [{ inventoryItemId: "a", qty, unit: "g", notes: "" }],
          notes: "",
        })
      ).not.toBeNull();
    }
  });

  it("accepts Persian digits", () => {
    expect(recipeDraftError(draft())).toBeNull();
  });
});

describe("toRecipePayload", () => {
  it("returns undefined for an empty recipe (keep the stored one)", () => {
    expect(toRecipePayload(emptyRecipeDraft())).toBeUndefined();
  });

  it("parses Persian digits and trims notes", () => {
    expect(toRecipePayload(draft())).toEqual({
      ingredients: [
        { inventoryItemId: "item-1", qty: 150, unit: "g", notes: "رنده‌شده" },
      ],
    });
  });

  it("keeps the recipe notes only when they carry text", () => {
    expect(
      toRecipePayload(draft({ notes: "  فقط برای ناهار  " }))?.notes
    ).toBe("فقط برای ناهار");
  });
});

describe("recipeDraftsEqual", () => {
  it("treats Persian and Latin digits for the same amount as equal", () => {
    const other = draft({
      ingredients: [
        { inventoryItemId: "item-1", qty: "150", unit: "g", notes: "رنده‌شده" },
      ],
    });
    expect(recipeDraftsEqual(draft(), other)).toBe(true);
  });

  it("sees a changed quantity, ingredient, unit or notes line", () => {
    expect(
      recipeDraftsEqual(
        draft(),
        draft({
          ingredients: [
            { inventoryItemId: "item-1", qty: "151", unit: "g", notes: "رنده‌شده" },
          ],
        })
      )
    ).toBe(false);
    expect(
      recipeDraftsEqual(
        draft(),
        draft({
          ingredients: [
            { inventoryItemId: "other", qty: "150", unit: "g", notes: "رنده‌شده" },
          ],
        })
      )
    ).toBe(false);
    expect(
      recipeDraftsEqual(
        draft(),
        draft({
          ingredients: [
            { inventoryItemId: "item-1", qty: "150", unit: "kg", notes: "رنده‌شده" },
          ],
        })
      )
    ).toBe(false);
  });
});
