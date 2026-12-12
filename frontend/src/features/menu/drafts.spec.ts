import { describe, expect, it } from "vitest";
import {
  draftMenus,
  hasUnsavedWizardWork,
  isDraftMenu,
  menuTreeCounts,
} from "./drafts";

describe("isDraftMenu", () => {
  it("is a draft only when it has no category AND no item", () => {
    expect(isDraftMenu({ categoriesCount: 0, itemsCount: 0 })).toBe(true);
  });

  it("is not a draft as soon as it holds a category", () => {
    expect(isDraftMenu({ categoriesCount: 1, itemsCount: 0 })).toBe(false);
  });

  it("is not a draft as soon as it holds an item", () => {
    expect(isDraftMenu({ categoriesCount: 0, itemsCount: 1 })).toBe(false);
  });

  it("never treats an unknown count as empty", () => {
    expect(isDraftMenu({ categoriesCount: null, itemsCount: 0 })).toBe(false);
    expect(isDraftMenu({ categoriesCount: 0 })).toBe(false);
    expect(isDraftMenu({})).toBe(false);
    expect(isDraftMenu(null)).toBe(false);
    expect(isDraftMenu(undefined)).toBe(false);
  });
});

describe("menuTreeCounts", () => {
  it("counts the live categories and their items", () => {
    expect(
      menuTreeCounts({
        categories: [
          { items: [{}, {}] },
          { items: [] },
          { items: [{}] },
        ],
      })
    ).toEqual({ categoriesCount: 3, itemsCount: 3 });
  });

  it("is 0/0 for a menu with an empty tree", () => {
    expect(menuTreeCounts({ categories: [] })).toEqual({
      categoriesCount: 0,
      itemsCount: 0,
    });
  });

  it("is null for a missing menu, which is never a draft", () => {
    expect(menuTreeCounts(null)).toBeNull();
    expect(menuTreeCounts(undefined)).toBeNull();
    expect(isDraftMenu(menuTreeCounts(null))).toBe(false);
  });

  it("stops reading a menu as a draft once it gains a category or an item", () => {
    expect(isDraftMenu(menuTreeCounts({ categories: [{ items: [] }] }))).toBe(
      false
    );
    expect(
      isDraftMenu(menuTreeCounts({ categories: [{ items: [{}] }] }))
    ).toBe(false);
  });
});

describe("draftMenus", () => {
  it("keeps only the 0/0 rows, in list order", () => {
    const rows = [
      { id: "a", categoriesCount: 0, itemsCount: 0 },
      { id: "b", categoriesCount: 2, itemsCount: 0 },
      { id: "c", categoriesCount: 0, itemsCount: 3 },
      { id: "d", categoriesCount: 0, itemsCount: 0 },
    ];
    expect(draftMenus(rows).map((row) => row.id)).toEqual(["a", "d"]);
  });

  it("is empty for a missing list", () => {
    expect(draftMenus(null)).toEqual([]);
    expect(draftMenus(undefined)).toEqual([]);
  });
});

describe("hasUnsavedWizardWork", () => {
  it("warns while the created menu is still an unfinished draft", () => {
    expect(
      hasUnsavedWizardWork({ formDirty: false, draftMenu: true })
    ).toBe(true);
  });

  it("warns for typed but unsubmitted form input", () => {
    expect(
      hasUnsavedWizardWork({ formDirty: true, draftMenu: false })
    ).toBe(true);
  });

  it("stays quiet once the menu has content and the form is clean", () => {
    expect(
      hasUnsavedWizardWork({ formDirty: false, draftMenu: false })
    ).toBe(false);
  });
});
