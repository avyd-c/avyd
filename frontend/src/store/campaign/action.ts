import api from "@/libs/axios";
import { createAsyncThunk } from "@reduxjs/toolkit";
import { ErrorResponse, handleError } from "../handleError";
import {
  buildCampaignListQuery,
  type CampaignListArgs,
} from "@/features/campaign/list";
import {
  CAMPAIGN_DISPATCH_PAGE_SIZE,
} from "@/features/campaign/dispatch";
import type {
  CampaignDispatchType,
  CampaignPreviewType,
} from "@/features/campaign/types";
import type {
  CreateCampaignBody,
  UpdateCampaignBody,
} from "@/features/campaign/schemas";
import type { PreviewCampaignBody } from "@/features/campaign/preview";

/**
 * Campaign endpoints (#209) — the only place they are called.
 *
 * Every route is owner-only (`@Roles('user','admin')`), so failures go through
 * `handleError`: a dead session logs out, everything else rejects with the
 * envelope for the page to toast.
 */

export const getCampaigns = createAsyncThunk(
  "campaign/getCampaigns",
  async (args: CampaignListArgs, ThunkAPI) => {
    try {
      const response = await api.get("/campaign", {
        params: buildCampaignListQuery(args),
      });
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  },
);

export const getCampaign = createAsyncThunk(
  "campaign/getCampaign",
  async (id: string, ThunkAPI) => {
    try {
      const response = await api.get(`/campaign/${encodeURIComponent(id)}`);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  },
);

export interface CampaignDispatchArgs {
  campaignId: string;
  page?: number;
  limit?: number;
}

export const getCampaignDispatches = createAsyncThunk(
  "campaign/getCampaignDispatches",
  async (args: CampaignDispatchArgs, ThunkAPI) => {
    try {
      const response = await api.get(
        `/campaign/${encodeURIComponent(args.campaignId)}/dispatches`,
        {
          params: {
            page: args.page ?? 1,
            limit: args.limit ?? CAMPAIGN_DISPATCH_PAGE_SIZE,
          },
        },
      );
      return response.data as {
        data: CampaignDispatchType[];
        message: string;
        meta?: { total?: number; page?: number; limit?: number };
      };
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  },
);

export const createCampaign = createAsyncThunk(
  "campaign/createCampaign",
  async (body: CreateCampaignBody, ThunkAPI) => {
    try {
      const response = await api.post("/campaign/create", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  },
);

export const updateCampaign = createAsyncThunk(
  "campaign/updateCampaign",
  async (body: UpdateCampaignBody, ThunkAPI) => {
    try {
      const response = await api.post("/campaign/update", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  },
);

export const deleteCampaign = createAsyncThunk(
  "campaign/deleteCampaign",
  async (id: string, ThunkAPI) => {
    try {
      const response = await api.delete(`/campaign/${encodeURIComponent(id)}`);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  },
);

export const previewCampaign = createAsyncThunk(
  "campaign/previewCampaign",
  async (body: PreviewCampaignBody, ThunkAPI) => {
    try {
      const response = await api.post("/campaign/preview", body);
      return response.data as {
        data: CampaignPreviewType | null;
        message: string;
      };
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  },
);

/** One rendered message to an address the owner typed (or the push devices). */
export const testSendCampaign = createAsyncThunk(
  "campaign/testSendCampaign",
  async (body: { campaignId: string; address?: string }, ThunkAPI) => {
    try {
      const response = await api.post("/campaign/test-send", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  },
);

/** Schedules a campaign, or cancels the schedule when `scheduledAt` is absent. */
export const scheduleCampaign = createAsyncThunk(
  "campaign/scheduleCampaign",
  async (body: { campaignId: string; scheduledAt?: string }, ThunkAPI) => {
    try {
      const response = await api.post("/campaign/schedule", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  },
);

/** Sends now (or retries a failed campaign); idempotent per recipient. */
export const sendCampaign = createAsyncThunk(
  "campaign/sendCampaign",
  async (campaignId: string, ThunkAPI) => {
    try {
      const response = await api.post("/campaign/send", { campaignId });
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  },
);
