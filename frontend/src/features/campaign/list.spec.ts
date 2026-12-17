import { describe, expect, it } from "vitest";
import {
  CAMPAIGN_PAGE_SIZE,
  buildCampaignListQuery,
  campaignListView,
  campaignPageInfo,
  normalizeCampaign,
  readCampaignPage,
} from "./list";

const row = (overrides: Record<string, unknown> = {}) => ({
  _id: "c-1",
  id: "c-1",
  name: "کمپین پاییزه",
  channel: "sms",
  body: "سلام",
  segment: "loyal",
  inactiveDays: null,
  status: "draft",
  scheduledAt: null,
  sentAt: null,
  failedReason: "",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  ...overrides,
});

describe("buildCampaignListQuery", () => {
  it("defaults to the first page and the page size", () => {
    expect(buildCampaignListQuery()).toEqual({
      page: 1,
      limit: CAMPAIGN_PAGE_SIZE,
    });
  });

  it("adds only the filters that are set", () => {
    expect(
      buildCampaignListQuery({ page: 2, status: "sent", channel: "email" }),
    ).toEqual({ page: 2, limit: CAMPAIGN_PAGE_SIZE, status: "sent", channel: "email" });
    expect(
      buildCampaignListQuery({ status: null, channel: null }),
    ).toEqual({ page: 1, limit: CAMPAIGN_PAGE_SIZE });
  });

  it("clamps to the DTO bounds", () => {
    expect(buildCampaignListQuery({ page: 0, limit: 500 })).toEqual({
      page: 1,
      limit: 100,
    });
    expect(buildCampaignListQuery({ page: Number.NaN, limit: Number.NaN })).toEqual({
      page: 1,
      limit: CAMPAIGN_PAGE_SIZE,
    });
    // A negative value is clamped to the DTO minimum, like the customer list.
    expect(buildCampaignListQuery({ limit: -3 }).limit).toBe(1);
  });
});

describe("normalizeCampaign", () => {
  it("keeps a well-formed row and reads both id keys", () => {
    const campaign = normalizeCampaign(row({ inactiveDays: 14 }));
    expect(campaign).toMatchObject({
      _id: "c-1",
      id: "c-1",
      name: "کمپین پاییزه",
      channel: "sms",
      segment: "loyal",
      status: "draft",
      inactiveDays: 14,
    });
  });

  it("drops a row with no id and defaults unknown enums", () => {
    expect(normalizeCampaign({ name: "بی‌شناسه" })).toBeNull();
    expect(
      normalizeCampaign(
        row({ _id: "", channel: "fax", segment: "vip", status: "archived" }),
      ),
    ).toMatchObject({
      _id: "c-1",
      channel: "sms",
      segment: "all",
      status: "draft",
    });
  });

  it("ignores a non-positive inactive window", () => {
    expect(normalizeCampaign(row({ inactiveDays: 0 }))?.inactiveDays).toBeNull();
    expect(
      normalizeCampaign(row({ inactiveDays: "30" }))?.inactiveDays,
    ).toBeNull();
  });

  it("keeps dispatch counts only when the detail endpoint sent them", () => {
    expect(normalizeCampaign(row())?.dispatchCounts).toBeUndefined();
    expect(
      normalizeCampaign(
        row({ dispatchCounts: { sent: 2, failed: 1, pending: 0 } }),
      )?.dispatchCounts,
    ).toEqual({ sent: 2, failed: 1, pending: 0 });
  });
});

describe("readCampaignPage", () => {
  it("reads the paginated envelope and the real total", () => {
    const page = readCampaignPage({
      data: [row(), row({ _id: "c-2", id: "c-2" }), { name: "بی‌شناسه" }],
      meta: { page: 2, limit: 10, total: 25, totalPages: 3 },
    });
    expect(page.items.map((c) => c._id)).toEqual(["c-1", "c-2"]);
    expect(page).toMatchObject({ total: 25, page: 2, limit: 10 });
  });

  it("tolerates a malformed body", () => {
    expect(readCampaignPage({ data: null })).toEqual({
      items: [],
      total: 0,
      page: 1,
      limit: CAMPAIGN_PAGE_SIZE,
    });
    expect(readCampaignPage(undefined).items).toEqual([]);
  });
});

describe("campaignPageInfo", () => {
  it("derives the page count from the server total", () => {
    expect(campaignPageInfo(25, 1, 10)).toEqual({ totalPages: 3, safePage: 1 });
    expect(campaignPageInfo(25, 9, 10)).toEqual({ totalPages: 3, safePage: 3 });
    expect(campaignPageInfo(0, 1, 10)).toEqual({ totalPages: 1, safePage: 1 });
  });
});

describe("campaignListView", () => {
  it("decides loading, empty, error and stale once", () => {
    expect(
      campaignListView({ pending: true, error: null, count: 0 }).state,
    ).toBe("loading");
    expect(
      campaignListView({ pending: false, error: null, count: 0 }).state,
    ).toBe("empty");
    const error = campaignListView({
      pending: false,
      error: new Error("failed"),
      count: 0,
    });
    expect(error.state).toBe("error");
    expect(error.message).toBeTruthy();
    expect(
      campaignListView({ pending: false, error: new Error("x"), count: 2 })
        .state,
    ).toBe("stale");
    expect(
      campaignListView({ pending: false, error: null, count: 2 }).state,
    ).toBe("ready");
  });

  it("never paints a failure as the empty state", () => {
    const view = campaignListView({
      pending: false,
      error: { message: "خطا در دریافت" },
      count: 0,
    });
    expect(view.state).not.toBe("empty");
    expect(view.message).not.toBeNull();
  });
});
