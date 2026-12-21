import { describe, it, expect } from "vitest";
import {
  adoptServerTranslations,
  captureNewId,
  categoryChanged,
  collectMenuIds,
  categoryDirty,
  draftFromMenu,
  firstIssueMessage,
  forgetSettledDeletes,
  isDraftDirty,
  isHeaderDirty,
  itemChanged,
  itemDirty,
  newDraftKey,
  translationsEqual,
} from "./editor-draft";
import type {
  DraftItem,
  LoadedMenu,
  MenuDraft,
} from "./editor-draft";

/**
 * The draft model decides what a save sends, so its own semantics are worth
 * pinning: one comparison that lies either loses an edit or writes a row the
 * owner never touched. Pure helpers, no DOM — see `CONVENTIONS-frontend.md`.
 */

const item = (over: Partial<DraftItem> = {}): DraftItem => ({
  key: "i1",
  id: "item-1",
  name: "پیتزا",
  description: "",
  price: 250000,
  available: true,
  image: "./uploads/items/pizza.jpg",
  translations: [],
  ...over,
});

const loaded = (over: Partial<LoadedMenu> = {}): LoadedMenu => ({
  id: "menu-1",
  name: "منوی ناهار",
  slug: "lunch",
  theme: "classic",
  description: "",
  languages: ["fa", "en"],
  defaultLanguage: "fa",
  translations: [],
  image: "./uploads/menus/lunch.jpg",
  categories: [
    {
      id: "cat-1",
      name: "غذاها",
      image: "./uploads/menus/cat.jpg",
      translations: [],
      items: [
        {
          id: "item-1",
          name: "پیتزا",
          description: "",
          price: 250000,
          available: true,
          image: "./uploads/items/pizza.jpg",
          translations: [],
        },
      ],
    },
  ],
  ...over,
});

describe("draftFromMenu", () => {
  it("keys every row on its server id and normalises the empty values", () => {
    const draft = draftFromMenu(
      loaded({
        slug: "",
        description: "",
        languages: [],
        defaultLanguage: "",
        categories: [
          {
            id: "cat-1",
            name: "غذاها",
            image: "",
            items: [
              {
                id: "item-1",
                name: "پیتزا",
                description: "",
                price: 0,
                available: false,
                translations: undefined as never,
                image: undefined as never,
              },
            ],
          },
        ],
      })
    );

    expect(draft.slug).toBe("");
    expect(draft.description).toBe("");
    // A menu stored with no languages must not read as dirty against a form
    // that falls back to Persian.
    expect(draft.languages).toEqual(["fa"]);
    expect(draft.defaultLanguage).toBe("fa");
    expect(draft.categories[0].key).toBe("cat-1");
    expect(draft.categories[0].items[0]).toMatchObject({
      key: "item-1",
      id: "item-1",
      price: 0,
      available: false,
      description: "",
      image: "",
      translations: [],
    });
  });

  it("normalizes an unknown accent or card style to 'the theme decides'", () => {
    const draft = draftFromMenu(
      loaded({ accent: "neon" as never, cardStyle: "masonry" as never })
    );
    expect(draft.accent).toBeNull();
    expect(draft.cardStyle).toBeNull();

    const kept = draftFromMenu(
      loaded({ accent: "plum", cardStyle: "compact" })
    );
    expect(kept.accent).toBe("plum");
    expect(kept.cardStyle).toBe("compact");
  });
});

describe("dirty and changed comparisons", () => {
  const baseline = draftFromMenu(loaded());

  it("reads a freshly loaded menu as clean", () => {
    expect(isDraftDirty(baseline, baseline)).toBe(false);
    expect(categoryDirty(baseline.categories[0], baseline.categories[0])).toBe(
      false
    );
    expect(
      itemDirty(
        baseline.categories[0].items[0],
        baseline.categories[0].items[0]
      )
    ).toBe(false);
  });

  it("counts a renamed category as changed but a renamed item under it as not", () => {
    const renamed = {
      ...baseline.categories[0],
      name: "نوشیدنی‌ها",
    };
    expect(categoryChanged(renamed, baseline.categories[0])).toBe(true);
  });

  it("treats an empty image and a missing one as the same value", () => {
    const a = item({ image: "" });
    const b = item({ image: undefined });
    expect(itemChanged(a, b)).toBe(false);
  });

  it("treats a picked File as a change even against an identical path", () => {
    // A File is by definition new: picking one is the act of replacing, and a
    // string side must never win against it.
    const file = new File(["x"], "pizza.jpg", { type: "image/jpeg" });
    expect(itemChanged(item({ image: file }), item())).toBe(true);
    expect(itemChanged(item(), item({ image: file }))).toBe(true);
  });

  it("keeps a dropped row dirty: in the baseline, absent from the draft", () => {
    const draft: MenuDraft = { ...baseline, categories: [] };
    expect(isDraftDirty(draft, baseline)).toBe(true);
  });

  it("reads a row flagged for removal as dirty, and as never changed", () => {
    const removed = {
      ...baseline.categories[0],
      removed: true,
    };
    expect(categoryDirty(removed, baseline.categories[0])).toBe(true);
    // Removed rows are written by the delete path, never by an update.
    expect(categoryChanged(removed, baseline.categories[0])).toBe(false);
    expect(itemDirty(item({ removed: true }), item())).toBe(true);
    expect(itemChanged(item({ removed: true }), item())).toBe(false);
  });

  it("ignores an item edit when the category's own row is compared", () => {
    const category = {
      ...baseline.categories[0],
      items: [item({ name: "پیتزا مخصوص" })],
    };
    expect(categoryChanged(category, baseline.categories[0])).toBe(false);
    expect(categoryDirty(category, baseline.categories[0])).toBe(true);
  });
});

describe("isHeaderDirty", () => {
  const baseline = draftFromMenu(loaded());

  it("is false for the loaded values", () => {
    expect(
      isHeaderDirty(
        {
          name: "منوی ناهار",
          slug: "lunch",
          description: "",
          theme: "classic",
          languages: ["fa", "en"],
          defaultLanguage: "fa",
          translations: [],
        },
        baseline
      )
    ).toBe(false);
  });

  it("counts an accent or card-style override as a header change", () => {
    const unchanged = {
      name: "منوی ناهار",
      slug: "lunch",
      description: "",
      theme: "classic",
      languages: ["fa", "en"],
      defaultLanguage: "fa",
      translations: [],
    };
    expect(isHeaderDirty({ ...unchanged, accent: "plum" }, baseline)).toBe(true);
    expect(isHeaderDirty({ ...unchanged, cardStyle: "compact" }, baseline)).toBe(
      true
    );
    // null and "" both mean "the theme decides", so neither is a change.
    expect(isHeaderDirty({ ...unchanged, accent: null }, baseline)).toBe(false);
    expect(isHeaderDirty({ ...unchanged, accent: "" }, baseline)).toBe(false);
    expect(isHeaderDirty({ ...unchanged, cardStyle: null }, baseline)).toBe(
      false
    );
  });

  it("is true for a changed field and for a picked image", () => {
    expect(isHeaderDirty({ name: "شام" }, baseline)).toBe(true);
    expect(
      isHeaderDirty(
        { image: new File(["x"], "a.jpg", { type: "image/jpeg" }) },
        baseline
      )
    ).toBe(true);
  });

  it("treats a gallery path as a picked image, an empty string as none (#28)", () => {
    const unchanged = {
      name: "منوی ناهار",
      slug: "lunch",
      description: "",
      theme: "classic",
      languages: ["fa", "en"],
      defaultLanguage: "fa",
      translations: [],
    };
    expect(
      isHeaderDirty(
        { ...unchanged, image: "./uploads/menus/gallery.jpg" },
        baseline
      )
    ).toBe(true);
    expect(isHeaderDirty({ ...unchanged, image: "" }, baseline)).toBe(false);
  });

  it("treats an emptied slug box as 'keep the current one'", () => {
    expect(
      isHeaderDirty(
        {
          name: "منوی ناهار",
          slug: "",
          description: "",
          theme: "classic",
          languages: ["fa", "en"],
          defaultLanguage: "fa",
          translations: [],
        },
        baseline
      )
    ).toBe(false);
  });

  it("treats a changed slug as dirty", () => {
    expect(
      isHeaderDirty(
        {
          name: "منوی ناهار",
          slug: "dinner",
          description: "",
          theme: "classic",
          languages: ["fa", "en"],
          defaultLanguage: "fa",
          translations: [],
        },
        baseline
      )
    ).toBe(true);
  });
});

describe("collectMenuIds", () => {
  it("collects the ids of every node a menu payload carries", () => {
    expect(collectMenuIds(loaded())).toEqual(
      new Set(["menu-1", "cat-1", "item-1"])
    );
  });

  it("collects nested and duplicate ids once and ignores non-string ids", () => {
    const menu = {
      id: "menu-1",
      categories: [
        {
          id: "cat-1",
          items: [{ id: "item-1" }, { id: "item-1" }, { id: 42 }, { id: "" }],
        },
        { id: "cat-1", items: [] },
      ],
      meta: { id: "other-1" },
    };

    expect(collectMenuIds(menu)).toEqual(
      new Set(["menu-1", "cat-1", "item-1", "other-1"])
    );
  });

  it("returns an empty set for an empty or non-menu payload", () => {
    expect(collectMenuIds(null).size).toBe(0);
    expect(collectMenuIds({}).size).toBe(0);
    expect(collectMenuIds({ categories: [] }).size).toBe(0);
  });
});

describe("captureNewId", () => {
  it("returns the id the create call just handed back", () => {
    const known = collectMenuIds(loaded());
    const menu = loaded();
    const withNew = {
      ...menu,
      categories: [
        ...menu.categories,
        {
          id: "cat-2",
          name: "نوشیدنی‌ها",
          image: "",
          translations: [],
          items: [],
        },
      ],
    };

    expect(captureNewId(known, menu)).toBeUndefined();
    expect(captureNewId(known, withNew)).toBe("cat-2");
  });

  it("never mistakes an existing item id for a newly created category", () => {
    const menu = loaded();
    // The bug: seeding only with category ids made the first existing item
    // look like the id the create call had just handed back.
    const known = new Set(["menu-1", "cat-1"]);
    const withNew = {
      ...menu,
      categories: [
        ...menu.categories,
        {
          ...menu.categories[0],
          id: "cat-2",
          name: "نوشیدنی‌ها",
          items: [],
        },
      ],
    };

    // With an incomplete seed the answer is ambiguous, so it must never be
    // the existing row — and a caller that seeds all ids gets the new one.
    expect(captureNewId(known, withNew)).not.toBe("item-1");
    expect(captureNewId(collectMenuIds(menu), withNew)).toBe("cat-2");
  });

  it("returns a genuinely new item id and treats an existing one as known", () => {
    const menu = loaded();
    const known = collectMenuIds(menu);
    const withNew = {
      ...menu,
      categories: [
        {
          ...menu.categories[0],
          items: [
            ...menu.categories[0].items,
            { ...menu.categories[0].items[0], id: "item-2" },
          ],
        },
      ],
    };

    expect(captureNewId(known, menu)).toBeUndefined();
    expect(captureNewId(known, withNew)).toBe("item-2");
  });

  it("returns nothing when more than one id is new, so no row can be mis-tagged", () => {
    const menu = loaded();
    const withTwoNew = {
      ...menu,
      categories: [
        {
          ...menu.categories[0],
          items: [
            ...menu.categories[0].items,
            { ...menu.categories[0].items[0], id: "item-2" },
            { ...menu.categories[0].items[0], id: "item-3" },
          ],
        },
        { ...menu.categories[0], id: "cat-2", items: [] },
      ],
    };

    expect(captureNewId(collectMenuIds(menu), withTwoNew)).toBeUndefined();
  });

  it("handles a categories-only payload and an empty one", () => {
    const noItems = {
      ...loaded(),
      categories: [{ ...loaded().categories[0], items: [] }],
    };
    const withNew = {
      ...noItems,
      categories: [
        ...noItems.categories,
        { ...noItems.categories[0], id: "cat-2", items: [] },
      ],
    };

    expect(captureNewId(collectMenuIds(noItems), withNew)).toBe("cat-2");
    expect(captureNewId(new Set(), { categories: [] })).toBeUndefined();
    expect(captureNewId(collectMenuIds(loaded()), null)).toBeUndefined();
  });
});

describe("forgetSettledDeletes", () => {
  const base = draftFromMenu(loaded());

  it("drops a removed row with an id once its delete settled", () => {
    const draft: MenuDraft = {
      ...base,
      categories: [{ ...base.categories[0], removed: true }],
    };

    const next = forgetSettledDeletes(draft, new Set(["cat-1"]));
    expect(next.categories).toHaveLength(0);
  });

  it("keeps a removed row whose delete did not settle, id and all", () => {
    // A failed delete adds nothing to the settled set: the row stays so the
    // retry still sends it and the first 404 stays reportable.
    const draft: MenuDraft = {
      ...base,
      categories: [
        {
          ...base.categories[0],
          removed: true,
          items: [{ ...base.categories[0].items[0], removed: true }],
        },
      ],
    };

    const next = forgetSettledDeletes(draft, new Set());
    expect(next).toBe(draft);
    expect(next.categories[0].removed).toBe(true);
    expect(next.categories[0].id).toBe("cat-1");
    expect(next.categories[0].items[0].removed).toBe(true);
    expect(next.categories[0].items[0].id).toBe("item-1");
  });

  it("drops one settled item and keeps its category and its siblings", () => {
    const draft: MenuDraft = {
      ...base,
      categories: [
        {
          ...base.categories[0],
          items: [
            { ...base.categories[0].items[0], removed: true },
            item({ key: "item-2", id: "item-2", name: "چای" }),
          ],
        },
      ],
    };

    const next = forgetSettledDeletes(draft, new Set(["item-1"]));
    expect(next.categories).toHaveLength(1);
    expect(next.categories[0].id).toBe("cat-1");
    expect(next.categories[0].items.map((row) => row.id)).toEqual(["item-2"]);
    expect(next.categories[0].items[0].name).toBe("چای");
  });

  it("leaves unrelated rows and their edits untouched", () => {
    const draft: MenuDraft = {
      ...base,
      categories: [
        { ...base.categories[0], removed: true },
        {
          key: "cat-2",
          id: "cat-2",
          name: "نوشیدنی‌ها",
          image: "",
          translations: [],
          items: [item({ key: "item-2", id: "item-2", name: "چای" })],
        },
      ],
    };

    const next = forgetSettledDeletes(draft, new Set(["cat-1"]));
    expect(next.categories.map((category) => category.key)).toEqual(["cat-2"]);
    expect(next.categories[0].items[0].name).toBe("چای");
  });

  it("never drops a row the server has not given an id yet", () => {
    const draft: MenuDraft = {
      ...base,
      categories: [
        ...base.categories,
        {
          key: "new-cat",
          name: "دسرها",
          image: "",
          translations: [],
          items: [],
        },
      ],
    };

    // Keys are not ids: a settled id can never hide an unsaved row.
    const next = forgetSettledDeletes(draft, new Set(["new-cat"]));
    expect(next.categories).toHaveLength(2);
    expect(next.categories[1].key).toBe("new-cat");
  });
});

describe("translationsEqual", () => {
  it("compares rows by value, not by order sensitivity of fields", () => {
    expect(
      translationsEqual(
        [{ lang: "en", name: "Pizza", description: "" }],
        [{ lang: "en", name: "Pizza", description: "" }]
      )
    ).toBe(true);
    expect(
      translationsEqual([{ lang: "en", name: "Pizza" }], [
        { lang: "en", name: "پیتزا" },
      ])
    ).toBe(false);
    expect(translationsEqual(undefined, [])).toBe(true);
    expect(translationsEqual([], [{ lang: "en", name: "Pizza" }])).toBe(false);
  });
});

describe("adoptServerTranslations", () => {
  const baseline = draftFromMenu(loaded());

  /** The same menu back, with one row translated server-side. */
  const refreshed = (patch: {
    categoryTranslations?: LoadedMenu["categories"][number]["translations"];
    itemTranslations?: LoadedMenu["categories"][number]["items"][number]["translations"];
  }): LoadedMenu =>
    loaded({
      categories: [
        {
          ...loaded().categories[0],
          ...(patch.categoryTranslations
            ? { translations: patch.categoryTranslations }
            : {}),
          items: [
            {
              ...loaded().categories[0].items[0],
              ...(patch.itemTranslations
                ? { translations: patch.itemTranslations }
                : {}),
            },
          ],
        },
      ],
    });

  it("returns null when there is nothing to adopt", () => {
    expect(adoptServerTranslations(baseline, baseline, loaded())).toBeNull();
  });

  it("adopts into both halves for an untouched row, so it stays clean", () => {
    const server = refreshed({
      itemTranslations: [{ lang: "en", name: "Pizza", description: "" }],
    });

    const result = adoptServerTranslations(baseline, baseline, server);
    expect(result).not.toBeNull();

    const draftItem = result!.draft.categories[0].items[0];
    const baseItem = result!.baseline.categories[0].items[0];
    expect(draftItem.translations).toEqual(server.categories[0].items[0].translations);
    expect(baseItem.translations).toEqual(draftItem.translations);
    // The whole point: the row is still clean, so no write is ever sent for it
    // and the pass's output cannot be overwritten by a later save.
    expect(isDraftDirty(result!.draft, result!.baseline)).toBe(false);
    expect(itemChanged(draftItem, baseItem)).toBe(false);
  });

  it("adopts an untouched row next to an owner-edited one, and keeps that one dirty", () => {
    // A mixed response: the pass translated both rows, the owner had only
    // hand-edited the item. The category adopts (into both halves, so it
    // stays clean); the item keeps the owner's rows and its pre-pass
    // baseline, so it stays dirty and their text is what gets sent.
    const server = refreshed({
      categoryTranslations: [{ lang: "en", name: "Foods", description: "" }],
      itemTranslations: [{ lang: "en", name: "Pizza", description: "" }],
    });
    const draft: MenuDraft = {
      ...baseline,
      categories: [
        {
          ...baseline.categories[0],
          items: [
            item({ translations: [{ lang: "en", name: "MY OWN TEXT" }] }),
          ],
        },
      ],
    };

    const result = adoptServerTranslations(draft, baseline, server);
    expect(result).not.toBeNull();

    // Category — untouched, so it adopted: its own row no longer earns a
    // write. (The category as a whole is still dirty, because the item under
    // it is the owner's edit — which is exactly the point of the next block.)
    expect(result!.draft.categories[0].translations).toEqual([
      { lang: "en", name: "Foods", description: "" },
    ]);
    expect(
      categoryChanged(
        result!.draft.categories[0],
        result!.baseline.categories[0]
      )
    ).toBe(false);
    expect(
      isDraftDirty(result!.draft, result!.baseline)
    ).toBe(true);

    // Item — the owner's text survives, and its baseline is the pre-pass one.
    const draftItem = result!.draft.categories[0].items[0];
    const baseItem = result!.baseline.categories[0].items[0];
    expect(draftItem.translations).toEqual([{ lang: "en", name: "MY OWN TEXT" }]);
    expect(baseItem.translations).toEqual([]);
    expect(itemDirty(draftItem, baseItem)).toBe(true);
  });

  it("adopts nothing when the only fresh rows belong to a row the owner edited", () => {
    const server = refreshed({
      itemTranslations: [{ lang: "en", name: "Pizza", description: "" }],
    });
    const draft: MenuDraft = {
      ...baseline,
      categories: [
        {
          ...baseline.categories[0],
          items: [
            item({ translations: [{ lang: "en", name: "MY OWN TEXT" }] }),
          ],
        },
      ],
    };

    // Nothing to adopt, so the caller is told to leave the draft exactly as
    // the owner left it — which is what "the owner's edit wins" means.
    expect(adoptServerTranslations(draft, baseline, server)).toBeNull();
  });

  it("never adds a baseline row for a draft row the server does not know", () => {
    const draft: MenuDraft = {
      ...baseline,
      categories: [
        ...baseline.categories,
        {
          key: "new-cat",
          name: "نوشیدنی‌ها",
          image: "./uploads/menus/drink.jpg",
          translations: [],
          items: [],
        },
      ],
    };
    const server = refreshed({
      categoryTranslations: [{ lang: "en", name: "Foods", description: "" }],
    });

    const result = adoptServerTranslations(draft, baseline, server);
    expect(result).not.toBeNull();
    expect(result!.baseline.categories).toHaveLength(1);
    expect(result!.draft.categories).toHaveLength(2);
  });

  it("keeps a baseline row the draft has dropped", () => {
    const draft: MenuDraft = {
      ...baseline,
      categories: [{ ...baseline.categories[0], removed: true }],
    };
    const server = refreshed({
      categoryTranslations: [{ lang: "en", name: "Foods", description: "" }],
    });

    const result = adoptServerTranslations(draft, baseline, server);
    expect(result).not.toBeNull();
    expect(result!.baseline.categories).toHaveLength(1);
    // A dropped row can only stay dirty through its baseline twin.
    expect(isDraftDirty(result!.draft, result!.baseline)).toBe(true);
  });
});

describe("firstIssueMessage", () => {
  it("returns the first issue a zod error carries", () => {
    expect(firstIssueMessage({ issues: [{ message: "نام کوتاه است" }] })).toBe(
      "نام کوتاه است"
    );
  });

  it("falls back to a Persian sentence when there is nothing to read", () => {
    expect(firstIssueMessage(null)).toBe("مقادیر واردشده معتبر نیستند.");
  });
});

describe("newDraftKey", () => {
  it("is unique per call, even within the same millisecond", () => {
    const keys = new Set([newDraftKey("item"), newDraftKey("item")]);
    expect(keys.size).toBe(2);
  });
});
