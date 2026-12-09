import { describe, expect, it } from "vitest";
import {
  activeTone,
  clampPage,
  filterByQuery,
  isEditableSubscriptionStatus,
  paginate,
  roleTone,
  subscriptionStatusLabel,
  subscriptionStatusTone,
  PAGE_STATE_DEFAULT_LIMIT,
  PAGE_STATE_MAX_LIMIT,
} from "./page-state";

describe("paginate", () => {
  it("computes total pages and offset for the first page", () => {
    expect(paginate(95, 1, 10)).toEqual({
      totalPages: 10,
      safePage: 1,
      offset: 0,
    });
  });

  it("computes the offset for a middle page", () => {
    expect(paginate(95, 3, 10)).toEqual({
      totalPages: 10,
      safePage: 3,
      offset: 20,
    });
  });

  it("reports zero pages for an empty collection", () => {
    expect(paginate(0, 1, 10)).toEqual({
      totalPages: 0,
      safePage: 1,
      offset: 0,
    });
  });

  it("clamps a page past the end to the last page", () => {
    expect(paginate(25, 99, 10)).toEqual({
      totalPages: 3,
      safePage: 3,
      offset: 20,
    });
  });

  it("clamps zero and negative pages to the first page", () => {
    expect(paginate(25, 0, 10).safePage).toBe(1);
    expect(paginate(25, -4, 10)).toEqual({
      totalPages: 3,
      safePage: 1,
      offset: 0,
    });
  });

  it("caps the limit at PAGE_STATE_MAX_LIMIT", () => {
    const result = paginate(500, 1, 10_000);
    expect(result).toEqual({ totalPages: 5, safePage: 1, offset: 0 });
    expect(PAGE_STATE_MAX_LIMIT).toBe(100);
  });

  it("floors zero and negative limits to a single row per page", () => {
    expect(paginate(5, 1, 0)).toEqual({
      totalPages: 5,
      safePage: 1,
      offset: 0,
    });
    expect(paginate(5, 1, -3).totalPages).toBe(5);
  });

  it("falls back to the default limit for non-numeric input", () => {
    expect(paginate(45, 1, Number.NaN)).toEqual({
      totalPages: 5,
      safePage: 1,
      offset: 0,
    });
    expect(PAGE_STATE_DEFAULT_LIMIT).toBe(10);
  });
});

describe("filterByQuery", () => {
  const rows = [
    { id: "1", name: "Ali Rezaei", role: "admin", user: { name: "Ali" } },
    { id: "2", name: "Sara Ahmadi", role: "user", user: { name: "Sara" } },
    { id: "3", name: "REZA Karimi", role: "user", user: { name: null } },
  ];

  it("returns every row for an empty query", () => {
    expect(filterByQuery(rows, ["name"], "")).toBe(rows);
  });

  it("treats a whitespace-only query as empty", () => {
    expect(filterByQuery(rows, ["name"], "   ")).toBe(rows);
  });

  it("returns an empty list for empty rows", () => {
    expect(filterByQuery([], ["name"], "ali")).toEqual([]);
  });

  it("trims the query before matching", () => {
    expect(filterByQuery(rows, ["name"], "  sara  ")).toHaveLength(1);
  });

  it("matches case-insensitively across keys", () => {
    const matched = filterByQuery(rows, ["name", "role"], "REZA");
    expect(matched.map((row) => row.id)).toEqual(["1", "3"]);
  });

  it("resolves nested dot-path keys and skips null values", () => {
    const matched = filterByQuery(rows, ["user.name"], "sara");
    expect(matched.map((row) => row.id)).toEqual(["2"]);
  });

  it("matches numeric values via their string form", () => {
    const priced = [
      { id: "a", price: 1850000 },
      { id: "b", price: 200000 },
    ];
    expect(filterByQuery(priced, ["price"], "185")).toHaveLength(1);
  });
});

describe("admin tones", () => {
  it("maps roles", () => {
    expect(roleTone("admin")).toBe("info");
    expect(roleTone("user")).toBe("neutral");
  });

  it("maps active flags", () => {
    expect(activeTone(true)).toBe("success");
    expect(activeTone(false)).toBe("neutral");
  });

  it("maps subscription statuses", () => {
    expect(subscriptionStatusTone("pending")).toBe("neutral");
    expect(subscriptionStatusTone("completed")).toBe("success");
    expect(subscriptionStatusTone("failed")).toBe("danger");
    expect(subscriptionStatusTone("expired")).toBe("warning");
    expect(subscriptionStatusTone("cancelled")).toBe("neutral");
    expect(subscriptionStatusTone("unknown")).toBe("neutral");
  });
});

describe("subscription status helpers", () => {
  it("labels all five statuses in Persian", () => {
    expect(subscriptionStatusLabel("pending")).toBe("در انتظار");
    expect(subscriptionStatusLabel("completed")).toBe("تکمیل شده");
    expect(subscriptionStatusLabel("failed")).toBe("ناموفق");
    expect(subscriptionStatusLabel("expired")).toBe("منقضی شده");
    expect(subscriptionStatusLabel("cancelled")).toBe("لغو شده");
  });

  it("renders a dash for a null status", () => {
    expect(subscriptionStatusLabel(null)).toBe("—");
  });

  it("falls back to a Persian label for unknown statuses", () => {
    expect(subscriptionStatusLabel("refunded")).toBe("نامشخص");
  });

  it("allows editing only pending, completed and failed", () => {
    expect(isEditableSubscriptionStatus("pending")).toBe(true);
    expect(isEditableSubscriptionStatus("completed")).toBe(true);
    expect(isEditableSubscriptionStatus("failed")).toBe(true);
    expect(isEditableSubscriptionStatus("expired")).toBe(false);
    expect(isEditableSubscriptionStatus("cancelled")).toBe(false);
    expect(isEditableSubscriptionStatus(null)).toBe(false);
    expect(isEditableSubscriptionStatus("refunded")).toBe(false);
  });
});

describe("clampPage", () => {
  it("returns the page when in range", () => {
    expect(clampPage(2, 5)).toBe(2);
  });

  it("clamps a page past the end to the last page", () => {
    expect(clampPage(99, 3)).toBe(3);
  });

  it("clamps zero and negative pages to the first page", () => {
    expect(clampPage(0, 5)).toBe(1);
    expect(clampPage(-4, 5)).toBe(1);
  });

  it("treats an empty collection as a single valid page", () => {
    expect(clampPage(5, 0)).toBe(1);
    expect(clampPage(1, 0)).toBe(1);
  });
});
