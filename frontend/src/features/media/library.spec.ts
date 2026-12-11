import { describe, it, expect } from "vitest";
import {
  buildMediaListQuery,
  filterMediaItems,
  formatByteSize,
  normalizeMediaSearch,
  normalizeMediaStats,
  remainingStorageBytes,
  removeMediaItem,
  resolveTotalBytes,
  storageGate,
  sumMediaBytes,
} from "./library";

/**
 * Media library helper pins: the list page and the gallery picker both read
 * their search, byte totals and delete bookkeeping from here. Pure helpers
 * only, no DOM.
 */

const rows = [
  { id: "1", filename: "Logo.png", mimetype: "image/png", size: 1200 },
  { id: "2", filename: "menu-cover.webp", mimetype: "image/webp", size: 3400 },
  { id: "3", filename: "invoice.pdf", mimetype: "application/pdf", size: 800 },
];

describe("normalizeMediaSearch", () => {
  it("trims strings", () => {
    expect(normalizeMediaSearch("  logo  ")).toBe("logo");
  });

  it("returns empty for blank or non-string input", () => {
    expect(normalizeMediaSearch("   ")).toBe("");
    expect(normalizeMediaSearch(null)).toBe("");
    expect(normalizeMediaSearch(42)).toBe("");
  });
});

describe("buildMediaListQuery", () => {
  it("omits an empty search and keeps page/limit", () => {
    expect(buildMediaListQuery({ page: 2, limit: 20, search: "   " })).toEqual({
      page: 2,
      limit: 20,
    });
  });

  it("includes a normalized search", () => {
    expect(
      buildMediaListQuery({ page: 1, pageSize: 10, search: "  Logo  " }),
    ).toEqual({ page: 1, limit: 10, search: "Logo" });
  });

  it("supports positional arguments", () => {
    expect(buildMediaListQuery(3, 5, "png")).toEqual({
      page: 3,
      limit: 5,
      search: "png",
    });
  });

  it("drops non-finite page/limit", () => {
    expect(buildMediaListQuery({ page: NaN, limit: Infinity, search: "x" })).toEqual({
      search: "x",
    });
  });
});

describe("filterMediaItems", () => {
  it("returns everything on an empty query", () => {
    expect(filterMediaItems(rows, "")).toHaveLength(3);
    expect(filterMediaItems(rows, "   ")).toHaveLength(3);
  });

  it("matches filename case-insensitively", () => {
    expect(filterMediaItems(rows, "logo")).toHaveLength(1);
    expect(filterMediaItems(rows, "LOGO")).toHaveLength(1);
    expect(filterMediaItems(rows, "menu-cover")).toMatchObject([
      { id: "2" },
    ]);
  });

  it("matches mimetype", () => {
    expect(filterMediaItems(rows, "image/")).toHaveLength(2);
    expect(filterMediaItems(rows, "pdf")).toMatchObject([{ id: "3" }]);
  });

  it("returns an empty list when nothing matches", () => {
    expect(filterMediaItems(rows, "چیزی-که-نیست")).toHaveLength(0);
  });
});

describe("sumMediaBytes", () => {
  it("sums sizes", () => {
    expect(sumMediaBytes(rows)).toBe(5400);
  });

  it("treats missing or non-finite sizes as zero", () => {
    expect(
      sumMediaBytes([
        { size: 100 },
        { size: null },
        {},
        { size: NaN },
        { size: -50 },
      ]),
    ).toBe(100);
  });

  it("is zero for an empty page", () => {
    expect(sumMediaBytes([])).toBe(0);
  });
});

describe("resolveTotalBytes", () => {
  it("prefers the server aggregate when present", () => {
    expect(
      resolveTotalBytes({ count: 10, bytes: 9999, limitBytes: null }, 100),
    ).toBe(9999);
  });

  it("falls back to the page bytes when stats are missing", () => {
    expect(resolveTotalBytes(null, 100)).toBe(100);
    expect(resolveTotalBytes(undefined, 100)).toBe(100);
  });

  it("falls back when the aggregate is not a usable number", () => {
    expect(
      resolveTotalBytes({ count: 1, bytes: NaN, limitBytes: null }, 100),
    ).toBe(100);
    expect(
      resolveTotalBytes({ count: 1, bytes: -5, limitBytes: null }, 100),
    ).toBe(100);
  });
});

describe("removeMediaItem", () => {
  it("drops the row and decrements the total", () => {
    const next = removeMediaItem(rows, 10, "2");
    expect(next.items.map((r) => r.id)).toEqual(["1", "3"]);
    expect(next.total).toBe(9);
  });

  it("never lets the total go below zero", () => {
    expect(removeMediaItem(rows, 0, "1").total).toBe(0);
  });

  it("still decrements when the id is not on this page", () => {
    const next = removeMediaItem(rows, 10, "elsewhere");
    expect(next.items).toHaveLength(3);
    expect(next.total).toBe(9);
  });
});

describe("normalizeMediaStats", () => {
  it("reads count, bytes and the byte cap", () => {
    expect(
      normalizeMediaStats({ count: 7, bytes: 12345, limitBytes: 1024 }),
    ).toEqual({
      count: 7,
      bytes: 12345,
      limitBytes: 1024,
    });
  });

  it("floors fractional values and clamps negatives", () => {
    expect(
      normalizeMediaStats({ count: 2.9, bytes: -10, limitBytes: 1023.9 }),
    ).toEqual({
      count: 2,
      bytes: 0,
      limitBytes: 1023,
    });
  });

  it("maps an absent cap to null (no quota bar)", () => {
    expect(normalizeMediaStats({ count: 1, bytes: 2 })).toEqual({
      count: 1,
      bytes: 2,
      limitBytes: null,
    });
  });

  it("keeps 0 as a real cap and rejects NaN or negative caps", () => {
    expect(
      normalizeMediaStats({ count: 1, bytes: 2, limitBytes: 0 })?.limitBytes,
    ).toBe(0);
    expect(
      normalizeMediaStats({ count: 1, bytes: 2, limitBytes: NaN })?.limitBytes,
    ).toBeNull();
    expect(
      normalizeMediaStats({ count: 1, bytes: 2, limitBytes: -1 })?.limitBytes,
    ).toBeNull();
  });

  it("returns null for anything that is not a stats row", () => {
    expect(normalizeMediaStats(null)).toBeNull();
    expect(normalizeMediaStats(undefined)).toBeNull();
    expect(normalizeMediaStats("oops")).toBeNull();
    expect(normalizeMediaStats({ count: 1 })).toBeNull();
    expect(normalizeMediaStats({ bytes: 1 })).toBeNull();
    expect(normalizeMediaStats({ count: "7", bytes: 1 })).toBeNull();
  });
});

describe("storageGate", () => {
  it("is unknown without a cap reading", () => {
    expect(storageGate(10, undefined)).toBe("unknown");
  });

  it("is unlimited for a null cap", () => {
    expect(storageGate(10, null)).toBe("unlimited");
    expect(storageGate(Number.MAX_SAFE_INTEGER, null)).toBe("unlimited");
  });

  it("is not-in-plan for a zero cap, even with usage", () => {
    expect(storageGate(0, 0)).toBe("not-in-plan");
    expect(storageGate(500, 0)).toBe("not-in-plan");
  });

  it("is available below the cap and full at or over it", () => {
    expect(storageGate(0, 100)).toBe("available");
    expect(storageGate(99, 100)).toBe("available");
    expect(storageGate(100, 100)).toBe("full");
    expect(storageGate(101, 100)).toBe("full");
  });

  it("keeps the free plan's 100MB usable below its cap", () => {
    const hundredMb = 100 * 1024 * 1024;
    expect(storageGate(0, hundredMb)).toBe("available");
    expect(storageGate(hundredMb - 1, hundredMb)).toBe("available");
    expect(storageGate(hundredMb, hundredMb)).toBe("full");
  });

  it("never claims full from unreadable usage", () => {
    expect(storageGate(Number.NaN, 100)).toBe("available");
    expect(storageGate(Number.POSITIVE_INFINITY, 100)).toBe("available");
  });
});

describe("remainingStorageBytes", () => {
  it("is null when there is no cap to measure against", () => {
    expect(remainingStorageBytes(10, null)).toBeNull();
    expect(remainingStorageBytes(10, undefined)).toBeNull();
  });

  it("is the cap minus usage", () => {
    expect(remainingStorageBytes(40, 100)).toBe(60);
    expect(remainingStorageBytes(0, 100)).toBe(100);
  });

  it("is zero for a zero cap and never negative", () => {
    expect(remainingStorageBytes(0, 0)).toBe(0);
    expect(remainingStorageBytes(150, 100)).toBe(0);
  });

  it("treats unreadable usage as zero", () => {
    expect(remainingStorageBytes(Number.NaN, 100)).toBe(100);
    expect(remainingStorageBytes(-5, 100)).toBe(100);
  });
});

describe("formatByteSize", () => {
  it("keeps small values in bytes", () => {
    expect(formatByteSize(0)).toBe("۰ بایت");
    expect(formatByteSize(512)).toBe("۵۱۲ بایت");
    expect(formatByteSize(1023)).toBe("۱٬۰۲۳ بایت");
  });

  it("steps up through binary units at 1024", () => {
    expect(formatByteSize(1024)).toBe("۱ کیلوبایت");
    expect(formatByteSize(1536)).toBe("۱٫۵ کیلوبایت");
    expect(formatByteSize(1048576)).toBe("۱ مگابایت");
  });

  it("keeps the largest readable unit instead of a fraction of the next", () => {
    expect(formatByteSize(104857600)).toBe("۱۰۰ مگابایت");
    expect(formatByteSize(1073741824)).toBe("۱ گیگابایت");
    expect(formatByteSize(1099511627776)).toBe("۱ ترابایت");
  });

  it("rounds to at most one decimal place", () => {
    expect(formatByteSize(1587)).toBe("۱٫۵ کیلوبایت");
  });

  it("treats non-finite and negative sizes as zero", () => {
    expect(formatByteSize(NaN)).toBe("۰ بایت");
    expect(formatByteSize(Infinity)).toBe("۰ بایت");
    expect(formatByteSize(-1024)).toBe("۰ بایت");
  });
});
