import { createSlice, type SerializedError } from "@reduxjs/toolkit";
import type {
  CampaignChannel,
  CampaignDispatchType,
  CampaignPreviewType,
  CampaignSendResult,
  CampaignStatus,
  CampaignTestSendResult,
  CampaignType,
} from "@/features/campaign/types";
import {
  CAMPAIGN_DISPATCH_PAGE_SIZE,
  readDispatchPage,
} from "@/features/campaign/dispatch";
import { normalizeCampaign, readCampaignPage } from "@/features/campaign/list";
import { readCampaignPreview } from "@/features/campaign/preview";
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

export interface CampaignPreviewState {
  campaignId: string | null;
  /** Latest request; a late answer for a previous one is dropped. */
  requestId: string | null;
  data: CampaignPreviewType | null;
  pending: boolean;
  error: unknown;
}

export interface CampaignDispatchesState {
  campaignId: string | null;
  requestId: string | null;
  items: CampaignDispatchType[];
  total: number;
  page: number;
  limit: number;
  pending: boolean;
  error: unknown;
}

export function emptyPreview(): CampaignPreviewState {
  return {
    campaignId: null,
    requestId: null,
    data: null,
    pending: false,
    error: null,
  };
}

export function emptyDispatches(): CampaignDispatchesState {
  return {
    campaignId: null,
    requestId: null,
    items: [],
    total: 0,
    page: 1,
    limit: CAMPAIGN_DISPATCH_PAGE_SIZE,
    pending: false,
    error: null,
  };
}

export interface CampaignState {
  items: CampaignType[];
  /** Full count of matching campaigns from `meta.total`, not items.length. */
  total: number;
  page: number;
  limit: number;
  filters: { status: CampaignStatus | null; channel: CampaignChannel | null };
  /** One campaign from `GET /campaign/:id` (carries dispatchCounts). */
  current: CampaignType | null;
  lastCreated: CampaignType | null;
  /** Latest list request; a late page for a previous filter is dropped. */
  listRequestId: string | null;
  pending: boolean;
  error: SerializedError | null;
  /** The raw rejection behind `error`; the envelope's statusCode lives here. */
  lastError: unknown;
  preview: CampaignPreviewState;
  dispatches: CampaignDispatchesState;
  /** The campaign id with a send/schedule/test in flight, if any. */
  actingId: string | null;
  /** The last bulk-send result, kept for the preview panel summary. */
  lastSend: CampaignSendResult | null;
  /** The last test-send result. */
  lastTest: CampaignTestSendResult | null;
}

const initialState: CampaignState = {
  items: [],
  total: 0,
  page: 1,
  limit: 10,
  filters: { status: null, channel: null },
  current: null,
  lastCreated: null,
  listRequestId: null,
  pending: false,
  error: null,
  lastError: null,
  preview: emptyPreview(),
  dispatches: emptyDispatches(),
  actingId: null,
  lastSend: null,
  lastTest: null,
};

const dataOf = <T>(payload: unknown): T | null =>
  ((payload as { data?: T } | undefined)?.data as T | undefined) ?? null;

/** Replace one row in place; a row that is not on the page stays absent. */
function upsertCampaign(list: CampaignType[], row: CampaignType): void {
  const index = list.findIndex((campaign) => campaign._id === row._id);
  if (index !== -1) list[index] = row;
}

/** Apply what one send result tells us about a row; a reload refines the rest. */
function applySendOutcome(
  row: CampaignType,
  result: CampaignSendResult,
): void {
  row.status = result.status;
  if (result.status === "sent") {
    row.scheduledAt = null;
    row.failedReason = "";
  } else {
    row.failedReason = "campaign.send_failed";
  }
}

const campaignSlice = createSlice({
  name: "campaign",
  initialState,
  reducers: {
    clearPreview(state) {
      state.preview = emptyPreview();
    },
    clearDispatches(state) {
      state.dispatches = emptyDispatches();
    },
    clearCurrent(state) {
      state.current = null;
    },
    clearResults(state) {
      state.lastSend = null;
      state.lastTest = null;
    },
  },
  extraReducers(builder) {
    // List + CRUD share the slice's one pending flag (frontend conventions).
    const setPending = (state: CampaignState) => {
      state.pending = true;
      state.error = null;
      state.lastError = null;
    };
    const setDone = (state: CampaignState) => {
      state.pending = false;
      state.error = null;
      state.lastError = null;
    };
    const setRejected = (
      state: CampaignState,
      action: { error: SerializedError; payload?: unknown },
    ) => {
      state.pending = false;
      state.error = action.error;
      state.lastError = action.payload ?? action.error;
    };

    builder.addCase(getCampaigns.pending, (state, action) => {
      setPending(state);
      state.listRequestId = action.meta.requestId;
      state.filters = {
        status: action.meta.arg.status ?? null,
        channel: action.meta.arg.channel ?? null,
      };
    });
    builder.addCase(getCampaigns.rejected, (state, action) => {
      // An older page settling after a newer request must not clear the
      // newer request's pending flag or paint its failure.
      if (state.listRequestId !== action.meta.requestId) return;
      state.listRequestId = null;
      setRejected(state, action);
    });
    builder.addCase(getCampaigns.fulfilled, (state, action) => {
      if (state.listRequestId !== action.meta.requestId) return;
      state.listRequestId = null;
      setDone(state);
      const page = readCampaignPage(action.payload);
      state.items = page.items;
      state.total = page.total;
      state.page = page.page;
      state.limit = page.limit;
    });

    builder.addCase(getCampaign.pending, setPending);
    builder.addCase(getCampaign.rejected, setRejected);
    builder.addCase(getCampaign.fulfilled, (state, action) => {
      setDone(state);
      state.current = normalizeCampaign(dataOf(action.payload));
    });

    builder.addCase(createCampaign.pending, setPending);
    builder.addCase(createCampaign.rejected, setRejected);
    builder.addCase(createCampaign.fulfilled, (state, action) => {
      setDone(state);
      state.lastCreated = normalizeCampaign(dataOf(action.payload));
    });

    builder.addCase(updateCampaign.pending, setPending);
    builder.addCase(updateCampaign.rejected, setRejected);
    builder.addCase(updateCampaign.fulfilled, (state, action) => {
      setDone(state);
      const row = normalizeCampaign(dataOf(action.payload));
      if (!row) return;
      upsertCampaign(state.items, row);
      if (state.current?._id === row._id) state.current = row;
    });

    builder.addCase(deleteCampaign.pending, setPending);
    builder.addCase(deleteCampaign.rejected, setRejected);
    builder.addCase(deleteCampaign.fulfilled, (state, action) => {
      setDone(state);
      const id = action.meta.arg;
      state.items = state.items.filter((campaign) => campaign._id !== id);
      state.total = Math.max(0, state.total - 1);
      if (state.current?._id === id) state.current = null;
    });

    // ------------------------------------------------------------- preview
    builder.addCase(previewCampaign.pending, (state, action) => {
      state.preview = {
        campaignId: action.meta.arg.campaignId ?? null,
        requestId: action.meta.requestId,
        data: null,
        pending: true,
        error: null,
      };
    });
    builder.addCase(previewCampaign.fulfilled, (state, action) => {
      if (state.preview.requestId !== action.meta.requestId) return;
      state.preview.pending = false;
      state.preview.data = readCampaignPreview(action.payload);
      // A 200 whose body cannot be read is an error, never a zero audience.
      state.preview.error = state.preview.data
        ? null
        : "پاسخ پیش‌نمایش قابل خواندن نبود.";
    });
    builder.addCase(previewCampaign.rejected, (state, action) => {
      if (state.preview.requestId !== action.meta.requestId) return;
      state.preview.pending = false;
      state.preview.error = action.payload ?? action.error;
    });

    // ---------------------------------------------------------- dispatches
    builder.addCase(getCampaignDispatches.pending, (state, action) => {
      // A page change inside one campaign keeps the rows and the total on
      // screen: the log's page arithmetic reads that total, and zeroing it
      // while pending would clamp the page back to 1 and drop this answer.
      // Switching campaigns starts clean.
      const sameCampaign =
        state.dispatches.campaignId === action.meta.arg.campaignId;
      state.dispatches = {
        campaignId: action.meta.arg.campaignId,
        requestId: action.meta.requestId,
        items: sameCampaign ? state.dispatches.items : [],
        total: sameCampaign ? state.dispatches.total : 0,
        page: action.meta.arg.page ?? 1,
        limit: action.meta.arg.limit ?? CAMPAIGN_DISPATCH_PAGE_SIZE,
        pending: true,
        error: null,
      };
    });
    builder.addCase(getCampaignDispatches.fulfilled, (state, action) => {
      if (state.dispatches.requestId !== action.meta.requestId) return;
      const page = readDispatchPage(action.payload);
      state.dispatches.items = page.items;
      state.dispatches.total = page.total;
      state.dispatches.page = page.page;
      state.dispatches.limit = page.limit;
      state.dispatches.pending = false;
      state.dispatches.error = null;
    });
    builder.addCase(getCampaignDispatches.rejected, (state, action) => {
      if (state.dispatches.requestId !== action.meta.requestId) return;
      state.dispatches.pending = false;
      state.dispatches.error = action.payload ?? action.error;
    });

    // ------------------------------------------------- send / schedule / test
    builder.addCase(sendCampaign.pending, (state, action) => {
      state.actingId = action.meta.arg;
      state.lastSend = null;
    });
    builder.addCase(sendCampaign.fulfilled, (state, action) => {
      state.actingId = null;
      const result = dataOf<CampaignSendResult>(action.payload);
      state.lastSend = result;
      if (!result) return;
      const row = state.items.find(
        (campaign) => campaign._id === result.campaignId,
      );
      if (row) applySendOutcome(row, result);
      if (state.current?._id === result.campaignId) {
        applySendOutcome(state.current, result);
      }
    });
    builder.addCase(sendCampaign.rejected, (state) => {
      state.actingId = null;
    });

    builder.addCase(scheduleCampaign.pending, (state, action) => {
      state.actingId = action.meta.arg.campaignId;
    });
    builder.addCase(scheduleCampaign.fulfilled, (state, action) => {
      state.actingId = null;
      const row = normalizeCampaign(dataOf(action.payload));
      if (!row) return;
      upsertCampaign(state.items, row);
      if (state.current?._id === row._id) state.current = row;
    });
    builder.addCase(scheduleCampaign.rejected, (state) => {
      state.actingId = null;
    });

    builder.addCase(testSendCampaign.pending, (state, action) => {
      state.actingId = action.meta.arg.campaignId;
      state.lastTest = null;
    });
    builder.addCase(testSendCampaign.fulfilled, (state, action) => {
      state.actingId = null;
      state.lastTest = dataOf<CampaignTestSendResult>(action.payload);
    });
    builder.addCase(testSendCampaign.rejected, (state) => {
      state.actingId = null;
    });
  },
});

export const { clearPreview, clearDispatches, clearCurrent, clearResults } =
  campaignSlice.actions;
export default campaignSlice.reducer;
