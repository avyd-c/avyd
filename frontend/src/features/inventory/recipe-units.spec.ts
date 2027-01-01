import { describe, it, expect } from "vitest";
import {
  compatibleUnitsForBaseUnit,
  isRecipeUnitCompatible,
  recipeUnitFamily,
  recipeUnitFamilyForBaseUnit,
  recipeUnitShortLabel,
  resolveRecipeUnitAfterMaterialChange,
  unitForBaseUnit,
} from "./recipe-units";

describe("recipeUnitFamily", () => {
  it("maps every backend spelling onto its family", () => {
    expect(recipeUnitFamily("kg")).toBe("MASS");
    expect(recipeUnitFamily("g")).toBe("MASS");
    expect(recipeUnitFamily("mg")).toBe("MASS");
    expect(recipeUnitFamily("liter")).toBe("VOLUME");
    expect(recipeUnitFamily("l")).toBe("VOLUME");
    expect(recipeUnitFamily("ml")).toBe("VOLUME");
    expect(recipeUnitFamily("pcs")).toBe("COUNT");
    expect(recipeUnitFamily("piece")).toBe("COUNT");
    expect(recipeUnitFamily("pieces")).toBe("COUNT");
    expect(recipeUnitFamily("عدد")).toBe("COUNT");
  });

  it("reads unset and unknown units as no family", () => {
    expect(recipeUnitFamily("")).toBeNull();
    expect(recipeUnitFamily("ton")).toBeNull();
    expect(recipeUnitFamily(undefined)).toBeNull();
    expect(recipeUnitFamilyForBaseUnit("l")).toBe("VOLUME");
    expect(recipeUnitFamilyForBaseUnit(null)).toBeNull();
  });
});

describe("compatibleUnitsForBaseUnit", () => {
  it("offers only the UI units of the base unit's family", () => {
    expect(compatibleUnitsForBaseUnit("g")).toEqual(["g", "kg"]);
    expect(compatibleUnitsForBaseUnit("kg")).toEqual(["g", "kg"]);
    expect(compatibleUnitsForBaseUnit("mg")).toEqual(["g", "kg"]);
    expect(compatibleUnitsForBaseUnit("liter")).toEqual(["ml", "liter"]);
    expect(compatibleUnitsForBaseUnit("l")).toEqual(["ml", "liter"]);
    expect(compatibleUnitsForBaseUnit("ml")).toEqual(["ml", "liter"]);
    expect(compatibleUnitsForBaseUnit("pcs")).toEqual(["عدد"]);
    expect(compatibleUnitsForBaseUnit("piece")).toEqual(["عدد"]);
    expect(compatibleUnitsForBaseUnit("pieces")).toEqual(["عدد"]);
    expect(compatibleUnitsForBaseUnit("عدد")).toEqual(["عدد"]);
  });

  it("offers nothing for an unknown base unit", () => {
    expect(compatibleUnitsForBaseUnit("ton")).toEqual([]);
    expect(compatibleUnitsForBaseUnit("")).toEqual([]);
    expect(compatibleUnitsForBaseUnit(undefined)).toEqual([]);
  });
});

describe("isRecipeUnitCompatible", () => {
  it("accepts same-family units in any spelling", () => {
    expect(isRecipeUnitCompatible("g", "kg")).toBe(true);
    expect(isRecipeUnitCompatible("kg", "g")).toBe(true);
    expect(isRecipeUnitCompatible("liter", "ml")).toBe(true);
    expect(isRecipeUnitCompatible("pcs", "عدد")).toBe(true);
  });

  it("rejects cross-family, unset, and unknown units", () => {
    expect(isRecipeUnitCompatible("g", "ml")).toBe(false);
    expect(isRecipeUnitCompatible("ml", "عدد")).toBe(false);
    expect(isRecipeUnitCompatible("pcs", "g")).toBe(false);
    expect(isRecipeUnitCompatible("g", "")).toBe(false);
    expect(isRecipeUnitCompatible("g", "ton")).toBe(false);
    expect(isRecipeUnitCompatible("ton", "g")).toBe(false);
  });
});

describe("unitForBaseUnit", () => {
  it("defaults to the warehouse spelling's editable unit", () => {
    expect(unitForBaseUnit("g")).toBe("g");
    expect(unitForBaseUnit("kg")).toBe("kg");
    expect(unitForBaseUnit("mg")).toBe("g");
    expect(unitForBaseUnit("liter")).toBe("liter");
    expect(unitForBaseUnit("l")).toBe("liter");
    expect(unitForBaseUnit("ml")).toBe("ml");
    expect(unitForBaseUnit("pcs")).toBe("عدد");
    expect(unitForBaseUnit("piece")).toBe("عدد");
    expect(unitForBaseUnit("pieces")).toBe("عدد");
    expect(unitForBaseUnit("عدد")).toBe("عدد");
  });

  it("keeps the legacy grams fallback for an unknown or missing unit", () => {
    expect(unitForBaseUnit(undefined)).toBe("g");
    expect(unitForBaseUnit("ton")).toBe("g");
  });
});

describe("resolveRecipeUnitAfterMaterialChange", () => {
  it("keeps a compatible previous unit, so a typed quantity keeps its meaning", () => {
    expect(resolveRecipeUnitAfterMaterialChange("g", "kg", true)).toBe("g");
    expect(resolveRecipeUnitAfterMaterialChange("kg", "g", true)).toBe("kg");
    expect(resolveRecipeUnitAfterMaterialChange("ml", "l", true)).toBe("ml");
  });

  it("unsets an incompatible previous unit when a quantity is already typed", () => {
    expect(resolveRecipeUnitAfterMaterialChange("g", "ml", true)).toBe("");
    expect(resolveRecipeUnitAfterMaterialChange("ml", "pcs", true)).toBe("");
    expect(resolveRecipeUnitAfterMaterialChange("", "g", true)).toBe("");
  });

  it("falls back to the new material's default unit while no quantity is typed", () => {
    expect(resolveRecipeUnitAfterMaterialChange("g", "ml", false)).toBe("ml");
    expect(resolveRecipeUnitAfterMaterialChange("", "kg", false)).toBe("kg");
    expect(resolveRecipeUnitAfterMaterialChange("g", "pcs", false)).toBe("عدد");
  });
});

describe("recipeUnitShortLabel", () => {
  it("labels every spelling in short Persian", () => {
    expect(recipeUnitShortLabel("g")).toBe("گرم");
    expect(recipeUnitShortLabel("kg")).toBe("کیلوگرم");
    expect(recipeUnitShortLabel("mg")).toBe("میلی‌گرم");
    expect(recipeUnitShortLabel("ml")).toBe("میلی‌لیتر");
    expect(recipeUnitShortLabel("liter")).toBe("لیتر");
    expect(recipeUnitShortLabel("l")).toBe("لیتر");
    expect(recipeUnitShortLabel("pcs")).toBe("عدد");
    expect(recipeUnitShortLabel("piece")).toBe("عدد");
    expect(recipeUnitShortLabel("عدد")).toBe("عدد");
  });

  it("echoes an unknown spelling and reads unset as empty", () => {
    expect(recipeUnitShortLabel("ton")).toBe("ton");
    expect(recipeUnitShortLabel("")).toBe("");
  });
});
