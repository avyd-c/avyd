import { describe, it, expect } from "vitest";
import {
  filterMenuContent,
  languageCoverage,
  translationEntryStatus,
} from "./editor-sections";

describe("filterMenuContent", () => {
  const categories = [
    {
      name: "قهوه‌ها",
      items: [{ name: "لاته" }, { name: "اسپرسو" }],
    },
    {
      name: "نوشیدنی سرد",
      items: [{ name: "آیس لاته" }, { name: "لیموناد" }],
    },
  ];

  it("returns the input itself for an empty query", () => {
    expect(filterMenuContent(categories, "")).toBe(categories);
    expect(filterMenuContent(categories, "   ")).toBe(categories);
  });

  it("keeps every item when the category name matches", () => {
    expect(filterMenuContent(categories, "قهوه")).toEqual([categories[0]]);
    expect(filterMenuContent(categories, "نوشیدنی")).toEqual([categories[1]]);
  });

  it("keeps only the matched items when an item name matches", () => {
    expect(filterMenuContent(categories, "اسپرسو")).toEqual([
      { name: "قهوه‌ها", items: [{ name: "اسپرسو" }] },
    ]);
    expect(filterMenuContent(categories, "لاته")).toEqual([
      { name: "قهوه‌ها", items: [{ name: "لاته" }] },
      { name: "نوشیدنی سرد", items: [{ name: "آیس لاته" }] },
    ]);
  });

  it("normalizes Arabic letters and ZWNJ before matching", () => {
    expect(filterMenuContent(categories, "كافه")).toEqual([]);
    expect(filterMenuContent(categories, "قهوه‌ها".replace("‌", " "))).toEqual([
      categories[0],
    ]);
  });

  it("returns nothing when nothing matches", () => {
    expect(filterMenuContent(categories, "چای")).toEqual([]);
  });
});

describe("translationEntryStatus", () => {
  const fields = ["name", "description"] as const;

  it("asks for completion when the name is empty", () => {
    expect(
      translationEntryStatus({
        name: "",
        description: "Hot latte",
        sourceDescription: "لاته داغ",
        fields,
      })
    ).toBe("نیاز به تکمیل");
    expect(
      translationEntryStatus({
        name: "  ",
        description: "",
        sourceDescription: "",
        fields,
      })
    ).toBe("نیاز به تکمیل");
  });

  it("accepts a translated name with no description when the source has none", () => {
    expect(
      translationEntryStatus({
        name: "Latte",
        description: "",
        sourceDescription: "",
        fields,
      })
    ).toBe("نام ترجمه شده · بدون توضیح");
  });

  it("asks for completion when the name is translated but a sourced description is not", () => {
    expect(
      translationEntryStatus({
        name: "Latte",
        description: "",
        sourceDescription: "لاته داغ",
        fields,
      })
    ).toBe("نیاز به تکمیل");
  });

  it("is complete when every bound field is filled", () => {
    expect(
      translationEntryStatus({
        name: "Latte",
        description: "Hot latte",
        sourceDescription: "لاته داغ",
        fields,
      })
    ).toBe("تکمیل");
    expect(
      translationEntryStatus({
        name: "Latte",
        description: "",
        sourceDescription: "لاته داغ",
        fields: ["name"],
      })
    ).toBe("تکمیل");
  });
});

describe("languageCoverage", () => {
  it("counts name and sourced-description fields across the whole tree", () => {
    const coverage = languageCoverage(
      {
        name: "کافه",
        description: "",
        translations: [{ lang: "en", name: "Cafe", description: "" }],
        categories: [
          {
            name: "قهوه‌ها",
            translations: [{ lang: "en", name: "Coffees" }],
            items: [
              {
                name: "لاته",
                description: "لاته داغ",
                translations: [
                  { lang: "en", name: "Latte", description: "Hot latte" },
                ],
              },
              {
                name: "اسپرسو",
                description: "غلیظ",
                translations: [{ lang: "en", name: "", description: "" }],
              },
            ],
          },
        ],
      },
      "en"
    );
    // Menu name done; menu description not counted (empty source).
    // Category name done; categories carry no description to count.
    // Latte name + description done; espresso name + description missing.
    expect(coverage).toEqual({ done: 4, total: 6 });
  });

  it("counts the source itself for the default language", () => {
    expect(
      languageCoverage(
        {
          name: "کافه",
          description: "توضیح",
          defaultLanguage: "fa",
          translations: [],
          categories: [],
        },
        "fa"
      )
    ).toEqual({ done: 2, total: 2 });
  });

  it("reads a missing tree as no fields", () => {
    expect(languageCoverage(null, "en")).toEqual({ done: 0, total: 0 });
    expect(languageCoverage(undefined, "en")).toEqual({ done: 0, total: 0 });
  });
});
