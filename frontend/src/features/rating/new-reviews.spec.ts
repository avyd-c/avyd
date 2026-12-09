import { describe, expect, it } from "vitest";
import {
  DEFAULT_RATING_NOTICE_PREFS,
  countReviewsAfter,
  readRatingNoticePrefs,
  serializeRatingNoticePrefs,
} from "./new-reviews";

describe("rating notice preferences", () => {
  it("defaults to showing the notice with no baselines", () => {
    expect(readRatingNoticePrefs(null)).toEqual(DEFAULT_RATING_NOTICE_PREFS);
    expect(DEFAULT_RATING_NOTICE_PREFS.showNewNotice).toBe(true);
    expect(DEFAULT_RATING_NOTICE_PREFS.lastSeenByMenu).toEqual({});
  });

  it("round-trips a stored preference", () => {
    const prefs = {
      showNewNotice: false,
      lastSeenByMenu: {
        "menu-a": "2026-12-04T10:00:00.000Z",
        "menu-b": "2026-12-03T09:00:00.000Z",
      },
    };

    expect(readRatingNoticePrefs(serializeRatingNoticePrefs(prefs))).toEqual(
      prefs,
    );
  });

  it("keeps a valid field when the stored value is partial", () => {
    expect(
      readRatingNoticePrefs(JSON.stringify({ showNewNotice: false })),
    ).toEqual({ showNewNotice: false, lastSeenByMenu: {} });
  });

  it("keeps only menus with a parseable baseline", () => {
    expect(
      readRatingNoticePrefs(
        JSON.stringify({
          lastSeenByMenu: {
            "menu-a": "2026-12-04T10:00:00.000Z",
            "menu-b": "not-a-date",
            "": "2026-12-04T10:00:00.000Z",
          },
        }),
      ).lastSeenByMenu,
    ).toEqual({ "menu-a": "2026-12-04T10:00:00.000Z" });
  });

  it("ignores corrupt JSON and non-boolean values", () => {
    expect(readRatingNoticePrefs("{not json")).toEqual(
      DEFAULT_RATING_NOTICE_PREFS,
    );
    expect(
      readRatingNoticePrefs(JSON.stringify({ showNewNotice: "yes" })),
    ).toEqual(DEFAULT_RATING_NOTICE_PREFS);
  });
});

describe("countReviewsAfter", () => {
  const at = (iso: string) => ({ createdAt: iso });

  it("counts only reviews strictly after the baseline", () => {
    const entries = [
      at("2026-12-04T09:59:59.000Z"),
      at("2026-12-04T10:00:00.000Z"),
      at("2026-12-04T10:00:01.000Z"),
    ];

    expect(countReviewsAfter(entries, "2026-12-04T10:00:00.000Z")).toBe(1);
  });

  it("treats the first visit to a menu as a baseline, not a backlog", () => {
    expect(countReviewsAfter([at("2026-12-04T10:00:00.000Z")], null)).toBe(0);
  });

  it("ignores entries without a parseable timestamp", () => {
    const entries = [
      { createdAt: "not-a-date" },
      { createdAt: undefined },
      at("2026-12-05T00:00:00.000Z"),
    ];

    expect(countReviewsAfter(entries, "2026-12-04T00:00:00.000Z")).toBe(1);
  });

  it("returns zero when the stored baseline is invalid", () => {
    expect(
      countReviewsAfter([at("2026-12-05T00:00:00.000Z")], "garbage"),
    ).toBe(0);
  });
});
