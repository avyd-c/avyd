import { describe, expect, it } from "vitest";
import type { ItemOptionGroupType } from "@/store/menu/menuSlice";
import {
  MAX_LINE_SELECTIONS,
  lineUnitPrice,
  normalizeLineSelections,
  orderLineKey,
  selectionsFromPicks,
  selectionsLabel,
  selectionsPriceDelta,
  validateLineSelections,
} from "./line-options";

/**
 * #32 pins for the pure option-pick rules shared by POS and the manual-order
 * modal: canonical picks, line identity, and the backend's own validation
 * (required groups, real group/option names, one pick per group, max 10).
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
    options: [
      { name: "کوچک", priceDelta: -5000 },
      { name: "بزرگ", priceDelta: 10000 },
    ],
  },
];

describe("normalizeLineSelections", () => {
  it("trims, drops blanks and sorts by group then option", () => {
    expect(
      normalizeLineSelections([
        { groupName: " اندازه ", optionName: "بزرگ" },
        { groupName: "شیر", optionName: " معمولی " },
        { groupName: "  ", optionName: "x" },
        { groupName: "y", optionName: "" },
      ])
    ).toEqual([
      { groupName: "اندازه", optionName: "بزرگ" },
      { groupName: "شیر", optionName: "معمولی" },
    ]);
  });

  it("keeps at most one pick per group (the first)", () => {
    expect(
      normalizeLineSelections([
        { groupName: "شیر", optionName: "معمولی" },
        { groupName: "شیر", optionName: "بادام" },
      ])
    ).toEqual([{ groupName: "شیر", optionName: "معمولی" }]);
  });

  it("is empty for null/undefined/non-array input", () => {
    expect(normalizeLineSelections(null)).toEqual([]);
    expect(normalizeLineSelections(undefined)).toEqual([]);
  });
});

describe("orderLineKey", () => {
  it("is the same for the same picks in a different order", () => {
    const a = orderLineKey("item-1", [
      { groupName: "شیر", optionName: "معمولی" },
      { groupName: "اندازه", optionName: "بزرگ" },
    ]);
    const b = orderLineKey("item-1", [
      { groupName: "اندازه", optionName: "بزرگ" },
      { groupName: "شیر", optionName: "معمولی" },
    ]);
    expect(a).toBe(b);
  });

  it("differs for a different pick or a different item", () => {
    const base = orderLineKey("item-1", [
      { groupName: "شیر", optionName: "معمولی" },
    ]);
    expect(
      orderLineKey("item-1", [{ groupName: "شیر", optionName: "بادام" }])
    ).not.toBe(base);
    expect(
      orderLineKey("item-2", [{ groupName: "شیر", optionName: "معمولی" }])
    ).not.toBe(base);
  });

  it("equals the no-selection key for an empty pick list", () => {
    expect(orderLineKey("item-1", [])).toBe(orderLineKey("item-1", undefined));
  });
});

describe("selectionsLabel", () => {
  it("joins the canonical picks in group order", () => {
    expect(
      selectionsLabel([
        { groupName: "شیر", optionName: "بادام" },
        { groupName: "اندازه", optionName: "بزرگ" },
      ])
    ).toBe("اندازه: بزرگ · شیر: بادام");
  });

  it("is empty without picks", () => {
    expect(selectionsLabel(undefined)).toBe("");
  });
});

describe("selectionsFromPicks", () => {
  it("follows group order and skips unpicked groups", () => {
    expect(
      selectionsFromPicks(groups, { شیر: "بادام" })
    ).toEqual([{ groupName: "شیر", optionName: "بادام" }]);
  });

  it("drops a stale option that is no longer on the item", () => {
    expect(selectionsFromPicks(groups, { شیر: "سویا" })).toEqual([]);
  });

  it("is empty without groups or picks", () => {
    expect(selectionsFromPicks(undefined, { شیر: "بادام" })).toEqual([]);
    expect(selectionsFromPicks(groups, undefined)).toEqual([]);
  });
});

describe("selectionsPriceDelta / lineUnitPrice", () => {
  it("sums the picked options' deltas", () => {
    expect(
      selectionsPriceDelta(groups, [
        { groupName: "شیر", optionName: "بادام" },
        { groupName: "اندازه", optionName: "بزرگ" },
      ])
    ).toBe(25000);
  });

  it("counts unknown picks as zero", () => {
    expect(
      selectionsPriceDelta(groups, [{ groupName: "شیر", optionName: "سویا" }])
    ).toBe(0);
    expect(selectionsPriceDelta(undefined, [])).toBe(0);
  });

  it("adds the deltas to the base price", () => {
    expect(
      lineUnitPrice(50000, groups, [{ groupName: "شیر", optionName: "بادام" }])
    ).toBe(65000);
    expect(lineUnitPrice(50000, groups, [])).toBe(50000);
  });
});

describe("validateLineSelections", () => {
  it("accepts a required group with exactly one pick", () => {
    expect(
      validateLineSelections(groups, [{ groupName: "شیر", optionName: "معمولی" }])
    ).toBeNull();
  });

  it("names the first missing required group", () => {
    expect(validateLineSelections(groups, [])).toBe(
      "انتخاب «شیر» الزامی است."
    );
  });

  it("keeps optional groups optional", () => {
    expect(
      validateLineSelections(groups, [{ groupName: "شیر", optionName: "معمولی" }])
    ).toBeNull();
    expect(
      validateLineSelections(groups, [
        { groupName: "شیر", optionName: "معمولی" },
        { groupName: "اندازه", optionName: "کوچک" },
      ])
    ).toBeNull();
  });

  it("rejects an unknown group or option", () => {
    expect(
      validateLineSelections(groups, [{ groupName: "شیر", optionName: "سویا" }])
    ).toBe("گزینهٔ انتخاب‌شده معتبر نیست.");
    expect(
      validateLineSelections(groups, [{ groupName: "قند", optionName: "کم" }])
    ).toBe("گزینهٔ انتخاب‌شده معتبر نیست.");
  });

  it("rejects any pick when the item has no groups", () => {
    expect(
      validateLineSelections([], [{ groupName: "شیر", optionName: "معمولی" }])
    ).toBe("گزینهٔ انتخاب‌شده معتبر نیست.");
    expect(validateLineSelections([], [])).toBeNull();
  });

  it("rejects two picks for one group", () => {
    expect(
      validateLineSelections(groups, [
        { groupName: "شیر", optionName: "معمولی" },
        { groupName: "شیر", optionName: "بادام" },
      ])
    ).toBe("برای هر گروه فقط یک گزینه مجاز است.");
  });

  it("rejects more than the backend's maximum picks", () => {
    const many = Array.from({ length: MAX_LINE_SELECTIONS + 1 }, (_, i) => ({
      groupName: `g${i}`,
      optionName: "o",
    }));
    expect(validateLineSelections(undefined, many)).toBe(
      "حداکثر ۱۰ گزینه برای هر آیتم مجاز است."
    );
  });

  it("only enforces structural rules when the groups are unknown", () => {
    expect(
      validateLineSelections(undefined, [{ groupName: "هرچی", optionName: "هرچی" }])
    ).toBeNull();
  });
});
