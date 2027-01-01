import { describe, it, expect } from "vitest";
import {
  appearanceDirtyOf,
  canonicalLanguageOrder,
  languagesDirtyOf,
  settingsDirtyOf,
  valuesEqual,
  type MenuSectionBaseline,
} from "./menu-editor-dirty";

const baseline: MenuSectionBaseline = {
  name: "منوی اصلی",
  slug: "main-menu",
  description: "توضیح منو",
  theme: "classic",
  accent: null,
  cardStyle: null,
  languages: ["fa", "en"],
  defaultLanguage: "fa",
  translations: [{ lang: "en", name: "Main menu", description: "" }],
};

describe("canonicalLanguageOrder", () => {
  it("sorts by the catalog order and keeps unknown codes at the end", () => {
    expect(canonicalLanguageOrder(["en", "fa"])).toEqual(["fa", "en"]);
    expect(canonicalLanguageOrder(["xx", "tr", "fa"])).toEqual([
      "fa",
      "tr",
      "xx",
    ]);
    expect(canonicalLanguageOrder(undefined)).toEqual([]);
    expect(canonicalLanguageOrder(null)).toEqual([]);
  });
});

describe("valuesEqual", () => {
  it("compares nested arrays and objects by value", () => {
    expect(valuesEqual({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] })).toBe(true);
    expect(valuesEqual({ a: [1, 2] }, { a: [1, 3] })).toBe(false);
    expect(valuesEqual([1], [1, 2])).toBe(false);
    expect(valuesEqual(undefined, {})).toBe(false);
  });

  it("treats a File as equal only to itself", () => {
    const file = new File(["x"], "x.png", { type: "image/png" });
    expect(valuesEqual(file, file)).toBe(true);
    expect(valuesEqual(file, new File(["x"], "x.png"))).toBe(false);
  });
});

describe("appearanceDirtyOf", () => {
  it("is clean when the form mirrors the stored appearance", () => {
    expect(
      appearanceDirtyOf(
        { theme: "classic", accent: undefined, cardStyle: undefined },
        baseline
      )
    ).toBe(false);
  });

  it("normalizes unknown/empty values onto the baseline instead of flagging them", () => {
    expect(appearanceDirtyOf({}, baseline)).toBe(false);
    expect(
      appearanceDirtyOf({ theme: "classic", accent: null }, baseline)
    ).toBe(false);
  });

  it("flags a theme, accent, or card-style change", () => {
    expect(appearanceDirtyOf({ theme: "midnight" }, baseline)).toBe(true);
    expect(appearanceDirtyOf({ accent: "sky" }, baseline)).toBe(true);
    expect(appearanceDirtyOf({ cardStyle: "grid" }, baseline)).toBe(true);
  });

  it("flags clearing a stored override back to the theme default", () => {
    const withOverride: MenuSectionBaseline = { ...baseline, accent: "sky" };
    expect(appearanceDirtyOf({ accent: undefined }, withOverride)).toBe(true);
  });
});

describe("languagesDirtyOf", () => {
  const clean = {
    languages: ["fa", "en"],
    defaultLanguage: "fa",
    translations: [{ lang: "en", name: "Main menu", description: "" }],
  };

  it("is clean when the form mirrors the stored languages", () => {
    expect(languagesDirtyOf(clean, baseline)).toBe(false);
  });

  it("ignores language order alone", () => {
    expect(
      languagesDirtyOf({ ...clean, languages: ["en", "fa"] }, baseline)
    ).toBe(false);
  });

  it("treats appended blank translation rows as no change", () => {
    expect(
      languagesDirtyOf(
        {
          ...clean,
          translations: [
            { lang: "en", name: "Main menu", description: "" },
            { lang: "ar", name: "", description: "" },
            { lang: "tr", name: "  ", description: "" },
          ],
        },
        baseline
      )
    ).toBe(false);
  });

  it("flags enabling/disabling a language and changing the default", () => {
    expect(
      languagesDirtyOf({ ...clean, languages: ["fa", "en", "ar"] }, baseline)
    ).toBe(true);
    expect(
      languagesDirtyOf({ ...clean, languages: ["fa"] }, baseline)
    ).toBe(true);
    expect(
      languagesDirtyOf({ ...clean, defaultLanguage: "en" }, baseline)
    ).toBe(true);
  });

  it("falls back to the first enabled language when the default is disabled", () => {
    // Mirrors the save path: a default that is no longer enabled resolves to
    // the first enabled language, which may or may not match the baseline.
    expect(
      languagesDirtyOf(
        { languages: ["en"], defaultLanguage: "fa", translations: [] },
        baseline
      )
    ).toBe(true);
    expect(
      languagesDirtyOf(
        { languages: ["en"], defaultLanguage: "fa", translations: [] },
        { ...baseline, languages: ["en"], defaultLanguage: "en" }
      )
    ).toBe(true);
  });

  it("flags edited translation text", () => {
    expect(
      languagesDirtyOf(
        {
          ...clean,
          translations: [{ lang: "en", name: "Changed", description: "" }],
        },
        baseline
      )
    ).toBe(true);
  });
});

describe("settingsDirtyOf", () => {
  const clean = {
    name: "منوی اصلی",
    description: "توضیح منو",
    slug: "",
    image: undefined,
  };

  it("is clean when the form mirrors the stored settings (empty slug = keep)", () => {
    expect(settingsDirtyOf(clean, baseline)).toBe(false);
  });

  it("treats the current slug typed back (any case/spacing) as no change", () => {
    expect(
      settingsDirtyOf({ ...clean, slug: " Main-Menu " }, baseline)
    ).toBe(false);
    expect(settingsDirtyOf({ ...clean, slug: "other-slug" }, baseline)).toBe(
      true
    );
  });

  it("flags clearing the description — the save path sends the empty string", () => {
    expect(settingsDirtyOf({ ...clean, description: "" }, baseline)).toBe(
      true
    );
    expect(
      settingsDirtyOf({ ...clean, description: undefined }, baseline)
    ).toBe(true);
  });

  it("flags a renamed menu and a picked image, not an untouched one", () => {
    expect(settingsDirtyOf({ ...clean, name: "نام جدید" }, baseline)).toBe(
      true
    );
    expect(settingsDirtyOf({ ...clean, image: "uploads/x.jpg" }, baseline)).toBe(
      true
    );
    expect(
      settingsDirtyOf(
        {
          ...clean,
          image: new File(["x"], "x.png", { type: "image/png" }),
        },
        baseline
      )
    ).toBe(true);
  });
});
