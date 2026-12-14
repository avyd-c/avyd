import api from "@/libs/axios";
import { createAsyncThunk } from "@reduxjs/toolkit";
import { ErrorResponse, handleError } from "../handleError";
import type {
  CreatePublicComplaintValues,
  NotifyComplaintValues,
  UpdateComplaintInput,
} from "@/features/complaint/schemas";

export interface ComplaintListParams {
  status?: string;
  type?: string;
  search?: string;
  page?: number;
  limit?: number;
}

// Public thunks never log the visitor out (no session exists here).
const rejectPublic = (
  error: unknown,
  ThunkAPI: { rejectWithValue: (v: unknown) => unknown },
) => {
  const err = error as ErrorResponse;
  return ThunkAPI.rejectWithValue(
    err.response?.data || "خطای ناشناخته رخ داد.",
  );
};

const stripEmpty = (obj: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(obj).filter(([, v]) => v !== "" && v !== undefined),
  );

export const createPublicComplaint = createAsyncThunk(
  "complaint/createPublicComplaint",
  async (body: CreatePublicComplaintValues, ThunkAPI) => {
    try {
      const response = await api.post(
        "/complaint/public/create",
        stripEmpty(body as Record<string, unknown>),
      );
      return response.data;
    } catch (error) {
      return rejectPublic(error, ThunkAPI);
    }
  },
);

export const getComplaints = createAsyncThunk(
  "complaint/getComplaints",
  async (params: ComplaintListParams, ThunkAPI) => {
    try {
      const response = await api.get("/complaint/", { params });
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  },
);

// Public read page (#296): the token is the whole credential, so it goes into
// the path encoded and a failure rejects locally (see `rejectPublic`).
export const getPublicComplaint = createAsyncThunk(
  "complaint/getPublicComplaint",
  async (token: string, ThunkAPI) => {
    try {
      const response = await api.get(
        `/complaint/public/${encodeURIComponent(token)}`,
      );
      return response.data;
    } catch (error) {
      return rejectPublic(error, ThunkAPI);
    }
  },
);

// Owner-initiated notification of an already-saved reply (#296). A delivery
// failure is a 200 with `notified: false`, so only a real 400/404 rejects.
export const notifyComplaint = createAsyncThunk(
  "complaint/notifyComplaint",
  async (body: NotifyComplaintValues, ThunkAPI) => {
    try {
      const response = await api.post("/complaint/notify", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  },
);

export const getComplaint = createAsyncThunk(
  "complaint/getComplaint",
  async (id: string, ThunkAPI) => {
    try {
      const response = await api.get(
        `/complaint/${encodeURIComponent(id)}`,
      );
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  },
);

export const updateComplaint = createAsyncThunk(
  "complaint/updateComplaint",
  // `Input` (not `Values`): `reply`/`status` are independently optional on
  // the wire, and `Values` marks the defaulted `reply` as required.
  async (body: UpdateComplaintInput, ThunkAPI) => {
    try {
      const response = await api.post("/complaint/update", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  },
);
