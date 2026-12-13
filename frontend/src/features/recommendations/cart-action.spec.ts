import { describe, expect, it } from "vitest";
import type { ItemOptionGroupType } from "@/store/menu/menuSlice";
import type { RecommendationItem } from "./schemas";
import {
  directCartLine,
  resolveRecommendationCartAction,
  resolveRecommendationEntries,
} from "./cart-action";

/**
 * #221 pins: a recommendation card may only add directly when the item is
 * plain and available; an item with option groups has to go through the
 * existing option picker, and an unavailable item (or a menu with ordering
 * off) renders a reason instead of a control. Pure helper only.
 */

const groups: ItemOptionGroupType[] = [
  {
    name: "شیر",
    required: true,
    options: [
      { name: "معمولی", priceDelta: 0 },
      { name: "بادام", priceDelta: 15000 },
    ],
  },
  {
    name: "اندازه",
    required: false,
    options: [{ name: "بزرگ", priceDelta: 10000 }],
  },
];

describe("resolveRecommendationCartAction", () => {
  it("adds a plain available item directly", () => {
    expect(resolveRecommendationCartAction({ available: true }, true)).toEqual(
      { kind: "add" }
    );
  });

  it("treats a missing or empty group list as a plain item", () => {
    expect(
      resolveRecommendationCartAction(
        { available: true, optionGroups: undefined },
        true
      )
    ).toEqual({ kind: "add" });
    expect(
      resolveRecommendationCartAction({ available: true, optionGroups: [] }, true)
    ).toEqual({ kind: "add" });
  });

  it("routes an item with option groups through the option flow", () => {
    expect(
      resolveRecommendationCartAction({ available: true, optionGroups: groups }, true)
    ).toEqual({ kind: "options", groups });
  });

  it("disables an unavailable item even when it has groups", () => {
    expect(
      resolveRecommendationCartAction(
        { available: false, optionGroups: groups },
        true
      )
    ).toEqual({ kind: "disabled", reason: "unavailable" });
  });

  it("keeps the unavailable reason when ordering is also off", () => {
    expect(resolveRecommendationCartAction({ available: false }, false)).toEqual(
      { kind: "disabled", reason: "unavailable" }
    );
  });

  it("disables an available item while ordering is off", () => {
    expect(
      resolveRecommendationCartAction({ available: true, optionGroups: groups }, false)
    ).toEqual({ kind: "disabled", reason: "ordering" });
    expect(resolveRecommendationCartAction({ available: true }, false)).toEqual({
      kind: "disabled",
      reason: "ordering",
    });
  });

  it("treats a missing item as unavailable", () => {
    expect(resolveRecommendationCartAction(undefined, true)).toEqual({
      kind: "disabled",
      reason: "unavailable",
    });
    expect(resolveRecommendationCartAction(null, true)).toEqual({
      kind: "disabled",
      reason: "unavailable",
    });
  });
});

describe("directCartLine", () => {
  it("copies the item identity and base price with no selections", () => {
    expect(directCartLine({ id: "item-1", name: "پیتزا", price: 120000 })).toEqual({
      menuItemId: "item-1",
      name: "پیتزا",
      unitPrice: 120000,
    });
  });
});

describe("resolveRecommendationEntries", () => {
  const pick = (itemId: string): RecommendationItem => ({
    itemId,
    reason: "history_repeat",
  });
  const byId = new Map([
    ["a", { id: "a", available: true }],
    ["b", { id: "b", available: false }],
  ]);

  it("keeps an unavailable item so its card can show the reason", () => {
    const entries = resolveRecommendationEntries(
      [pick("a"), pick("b")],
      byId
    );
    expect(entries.map((entry) => entry.item.id)).toEqual(["a", "b"]);
    expect(entries[1].item.available).toBe(false);
  });

  it("drops a pick the menu no longer contains", () => {
    expect(
      resolveRecommendationEntries([pick("a"), pick("gone")], byId).map(
        (entry) => entry.item.id
      )
    ).toEqual(["a"]);
  });

  it("keeps the wire order and is empty for no picks", () => {
    expect(
      resolveRecommendationEntries([pick("b"), pick("a")], byId).map(
        (entry) => entry.pick.itemId
      )
    ).toEqual(["b", "a"]);
    expect(resolveRecommendationEntries([], byId)).toEqual([]);
  });
});
