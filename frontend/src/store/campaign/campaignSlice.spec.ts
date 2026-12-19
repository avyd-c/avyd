import { describe, expect, it } from "vitest";
import reducer, {
  clearDispatches,
  clearPreview,
  clearResults,
} from "./campaignSlice";
import {
  createCampaign,
  deleteCampaign,
  getCampaign,
  getCampaignDispatches,
  getCampaigns,
  previewCampaign,
  scheduleCampaign,
  sendCampaign,
  testSendCampaign,
  updateCampaign,
} from "./action";
import type { CampaignType } from "@/features/campaign/types";

const campaign = (
  id: string,
  overrides: Partial<CampaignType> = {},
): CampaignType => ({
  _id: id,
  id,
  name: `کمپین ${id}`,
  channel: "sms",
  body: "سلام",
  segment: "all",
  inactiveDays: null,
  status: "draft",
  scheduledAt: null,
  sentAt: null,
  failedReason: "",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  ...overrides,
});

const listArgs = { page: 1, limit: 10 };

const listFulfilled = (items: CampaignType[], total: number) =>
  getCampaigns.fulfilled(
    {
      data: items,
      message: "ok",
      meta: { page: 1, limit: 10, total, totalPages: Math.ceil(total / 10) },
    },
    "req-list",
    listArgs,
  );

/** A settled list load, as the page produces it: pending, then fulfilled. */
const listed = (items: CampaignType[], total = items.length) =>
  reducer(
    reducer(undefined, getCampaigns.pending("req-list", listArgs)),
    listFulfilled(items, total),
  );

describe("campaignSlice", () => {
  it("stores one server page, its total and the active filters", () => {
    const pending = reducer(
      undefined,
      getCampaigns.pending("req-list", {
        page: 1,
        limit: 10,
        status: "sent",
        channel: "email",
      }),
    );
    const state = reducer(
      pending,
      listFulfilled([campaign("c-1"), campaign("c-2")], 25),
    );
    expect(state.items.map((c) => c._id)).toEqual(["c-1", "c-2"]);
    expect(state.total).toBe(25);
    expect(state.filters).toEqual({ status: "sent", channel: "email" });
    expect(state.pending).toBe(false);
    expect(state.error).toBeNull();
  });

  it("keeps the detail row separate from the list", () => {
    const state = reducer(
      reducer(undefined, getCampaign.pending("req-detail", "c-9")),
      getCampaign.fulfilled(
        { data: { ...campaign("c-9"), dispatchCounts: { sent: 2, failed: 1, pending: 0 } } },
        "req-detail",
        "c-9",
      ),
    );
    expect(state.current?._id).toBe("c-9");
    expect(state.current?.dispatchCounts).toEqual({
      sent: 2,
      failed: 1,
      pending: 0,
    });
    expect(state.items).toEqual([]);
  });

  it("records a created row without touching the page", () => {
    const state = reducer(
      undefined,
      createCampaign.fulfilled(
        { data: campaign("c-new"), message: "کمپین ساخته شد." },
        "req-create",
        { name: "جدید", channel: "sms", body: "متن", segment: "all" },
      ),
    );
    expect(state.lastCreated?._id).toBe("c-new");
    expect(state.items).toEqual([]);
  });

  it("folds an update into the list and the detail row", () => {
    let state = listed([campaign("c-1")], 1);
    state = reducer(
      state,
      getCampaign.fulfilled({ data: campaign("c-1") }, "req-detail", "c-1"),
    );
    state = reducer(
      state,
      updateCampaign.fulfilled(
        { data: campaign("c-1", { name: "ویرایش‌شده" }) },
        "req-update",
        { id: "c-1", name: "ویرایش‌شده" },
      ),
    );
    expect(state.items[0].name).toBe("ویرایش‌شده");
    expect(state.current?.name).toBe("ویرایش‌شده");
  });

  it("drops a deleted row, decrements the total and clears its detail", () => {
    let state = listed([campaign("c-1"), campaign("c-2")], 2);
    state = reducer(
      state,
      getCampaign.fulfilled({ data: campaign("c-1") }, "req-detail", "c-1"),
    );
    state = reducer(
      state,
      deleteCampaign.fulfilled({ data: null }, "req-del", "c-1"),
    );
    expect(state.items.map((c) => c._id)).toEqual(["c-2"]);
    expect(state.total).toBe(1);
    expect(state.current).toBeNull();
  });

  it("tracks pending and the raw rejection", () => {
    const pending = reducer(undefined, getCampaigns.pending("req-1", listArgs));
    expect(pending.pending).toBe(true);
    const rejected = reducer(
      pending,
      getCampaigns.rejected(new Error("failed"), "req-1", listArgs, {
        statusCode: 403,
        message: "پلن",
      }),
    );
    expect(rejected.pending).toBe(false);
    expect(rejected.error?.message).toBe("failed");
    expect(rejected.lastError).toMatchObject({ statusCode: 403 });
  });

  it("ignores a late list answer for a replaced request", () => {
    const first = reducer(undefined, getCampaigns.pending("req-1", listArgs));
    const second = reducer(
      first,
      getCampaigns.pending("req-2", { ...listArgs, page: 2 }),
    );
    const late = reducer(
      second,
      getCampaigns.fulfilled(
        {
          data: [campaign("c-old")],
          message: "ok",
          meta: { page: 1, limit: 10, total: 1 },
        },
        "req-1",
        listArgs,
      ),
    );
    expect(late.items).toEqual([]);
    expect(late.pending).toBe(true);

    const latest = reducer(
      late,
      getCampaigns.fulfilled(
        {
          data: [campaign("c-new")],
          message: "ok",
          meta: { page: 2, limit: 10, total: 11 },
        },
        "req-2",
        { ...listArgs, page: 2 },
      ),
    );
    expect(latest.items.map((c) => c._id)).toEqual(["c-new"]);
    expect(latest.pending).toBe(false);
  });

  it("ignores a late list failure for a replaced request", () => {
    const first = reducer(undefined, getCampaigns.pending("req-1", listArgs));
    const second = reducer(first, getCampaigns.pending("req-2", listArgs));
    const late = reducer(
      second,
      getCampaigns.rejected(new Error("old"), "req-1", listArgs, {
        statusCode: 500,
      }),
    );
    expect(late.pending).toBe(true);
    expect(late.lastError).toBeNull();
  });

  describe("preview", () => {
    it("stores the audience of the requested campaign", () => {
      const args = { campaignId: "c-1" };
      const state = reducer(
        reducer(undefined, previewCampaign.pending("req-p", args)),
        previewCampaign.fulfilled(
          {
            data: {
              segment: "loyal",
              channel: "sms",
              eligible: 12,
              optedOut: 3,
              sample: [],
            },
            message: "ok",
          },
          "req-p",
          args,
        ),
      );
      expect(state.preview.campaignId).toBe("c-1");
      expect(state.preview.data).toMatchObject({ eligible: 12, optedOut: 3 });
      expect(state.preview.pending).toBe(false);
    });

    it("ignores a late answer for a replaced request", () => {
      const first = reducer(
        undefined,
        previewCampaign.pending("req-1", { campaignId: "c-1" }),
      );
      const second = reducer(
        first,
        previewCampaign.pending("req-2", { campaignId: "c-2" }),
      );
      const late = reducer(
        second,
        previewCampaign.fulfilled(
          { data: { eligible: 1, optedOut: 0, sample: [] } as never, message: "ok" },
          "req-1",
          { campaignId: "c-1" },
        ),
      );
      expect(late.preview.campaignId).toBe("c-2");
      expect(late.preview.data).toBeNull();
      expect(late.preview.pending).toBe(true);
    });

    it("treats an unreadable 200 as an error, not a zero audience", () => {
      const args = { campaignId: "c-1" };
      const state = reducer(
        reducer(undefined, previewCampaign.pending("req-p", args)),
        previewCampaign.fulfilled({ data: null, message: "ok" }, "req-p", args),
      );
      expect(state.preview.data).toBeNull();
      expect(state.preview.error).toBeTruthy();
    });

    it("is cleared when the panel closes", () => {
      const args = { campaignId: "c-1" };
      const state = reducer(
        reducer(undefined, previewCampaign.pending("req-p", args)),
        previewCampaign.fulfilled(
          { data: { eligible: 2, optedOut: 0, sample: [] } as never, message: "ok" },
          "req-p",
          args,
        ),
      );
      expect(reducer(state, clearPreview()).preview.data).toBeNull();
    });
  });

  describe("dispatch log", () => {
    const args = { campaignId: "c-1", page: 1, limit: 10 };

    it("stores the page of the requested campaign", () => {
      const state = reducer(
        reducer(undefined, getCampaignDispatches.pending("req-d", args)),
        getCampaignDispatches.fulfilled(
          {
            data: [
              {
                _id: "d-1",
                id: "d-1",
                recipient: "0912",
                status: "sent",
                attempts: 1,
              },
            ] as never,
            message: "ok",
            meta: { total: 21, page: 1, limit: 10 },
          },
          "req-d",
          args,
        ),
      );
      expect(state.dispatches.campaignId).toBe("c-1");
      expect(state.dispatches.items.map((d) => d._id)).toEqual(["d-1"]);
      expect(state.dispatches.total).toBe(21);
      expect(state.dispatches.pending).toBe(false);
    });

    it("never shows another campaign's rows while a page loads", () => {
      let state = reducer(
        undefined,
        getCampaignDispatches.pending("req-1", args),
      );
      state = reducer(
        state,
        getCampaignDispatches.fulfilled(
          { data: [{ _id: "d-1", id: "d-1" }] as never, message: "ok", meta: { total: 1 } },
          "req-1",
          args,
        ),
      );
      state = reducer(
        state,
        getCampaignDispatches.pending("req-2", {
          ...args,
          campaignId: "c-2",
        }),
      );
      expect(state.dispatches.campaignId).toBe("c-2");
      expect(state.dispatches.items).toEqual([]);
    });

    it("keeps the rows and total while the next page loads", () => {
      let state = reducer(
        undefined,
        getCampaignDispatches.pending("req-1", args),
      );
      state = reducer(
        state,
        getCampaignDispatches.fulfilled(
          {
            data: [{ _id: "d-1", id: "d-1" }] as never,
            message: "ok",
            meta: { total: 21, page: 1, limit: 10 },
          },
          "req-1",
          args,
        ),
      );
      state = reducer(
        state,
        getCampaignDispatches.pending("req-2", { ...args, page: 2 }),
      );
      // Zeroing the total here would clamp the requested page back to 1.
      expect(state.dispatches.items.map((d) => d._id)).toEqual(["d-1"]);
      expect(state.dispatches.total).toBe(21);
      expect(state.dispatches.page).toBe(2);
      expect(state.dispatches.pending).toBe(true);
    });

    it("is cleared when the log closes", () => {
      const state = reducer(
        undefined,
        getCampaignDispatches.pending("req-d", args),
      );
      expect(reducer(state, clearDispatches()).dispatches.campaignId).toBeNull();
    });
  });

  describe("send / schedule / test", () => {
    it("keeps the send result and marks the row with the outcome", () => {
      let state = listed(
        [
          campaign("c-1", {
            status: "scheduled",
            scheduledAt: "2026-01-02T10:00:00.000Z",
          }),
        ],
        1,
      );
      state = reducer(state, sendCampaign.pending("req-s", "c-1"));
      expect(state.actingId).toBe("c-1");
      state = reducer(
        state,
        sendCampaign.fulfilled(
          {
            data: {
              campaignId: "c-1",
              status: "sent",
              sent: 4,
              failed: 0,
              skipped: 0,
            },
          },
          "req-s",
          "c-1",
        ),
      );
      expect(state.actingId).toBeNull();
      expect(state.lastSend).toMatchObject({ status: "sent", sent: 4 });
      expect(state.items[0].status).toBe("sent");
      // A sent campaign is no longer scheduled and has no failure reason.
      expect(state.items[0].scheduledAt).toBeNull();
      expect(state.items[0].failedReason).toBe("");
      expect(reducer(state, clearResults()).lastSend).toBeNull();
    });

    it("marks a failed send with its failure reason", () => {
      let state = listed([campaign("c-1")], 1);
      state = reducer(
        state,
        sendCampaign.fulfilled(
          {
            data: {
              campaignId: "c-1",
              status: "failed",
              sent: 0,
              failed: 1,
              skipped: 0,
            },
          },
          "req-s",
          "c-1",
        ),
      );
      expect(state.items[0].status).toBe("failed");
      expect(state.items[0].failedReason).toBe("campaign.send_failed");
    });

    it("clears the acting id on a rejected send", () => {
      const state = reducer(
        reducer(undefined, sendCampaign.pending("req-s", "c-1")),
        sendCampaign.rejected(new Error("no recipients"), "req-s", "c-1", {
          statusCode: 400,
        }),
      );
      expect(state.actingId).toBeNull();
      expect(state.lastSend).toBeNull();
    });

    it("folds a schedule and its cancellation back into the row", () => {
      let state = listed([campaign("c-1")], 1);
      state = reducer(
        state,
        scheduleCampaign.fulfilled(
          {
            data: campaign("c-1", {
              status: "scheduled",
              scheduledAt: "2026-12-18T10:30:00.000Z",
            }),
          },
          "req-sch",
          { campaignId: "c-1", scheduledAt: "2026-12-18T10:30:00.000Z" },
        ),
      );
      expect(state.items[0].status).toBe("scheduled");
      state = reducer(
        state,
        scheduleCampaign.fulfilled(
          { data: campaign("c-1", { status: "draft", scheduledAt: null }) },
          "req-sch2",
          { campaignId: "c-1" },
        ),
      );
      expect(state.items[0]).toMatchObject({
        status: "draft",
        scheduledAt: null,
      });
    });

    it("keeps the last test-send counts", () => {
      const state = reducer(
        reducer(
          undefined,
          testSendCampaign.pending("req-t", { campaignId: "c-1" }),
        ),
        testSendCampaign.fulfilled(
          { data: { sent: 1, failed: 0 } },
          "req-t",
          { campaignId: "c-1" },
        ),
      );
      expect(state.lastTest).toEqual({ sent: 1, failed: 0 });
      expect(state.actingId).toBeNull();
    });
  });
});
