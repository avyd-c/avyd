import api from "@/libs/axios";
import { createAsyncThunk } from "@reduxjs/toolkit";
import { ErrorResponse, handleError } from "../handleError";
import type { CreateProposalValues } from "@/features/stock-proposal/schemas";

export interface ProposalListParams {
  status?: string;
  page?: number;
  limit?: number;
}

export const getProposals = createAsyncThunk(
  "stockProposal/getProposals",
  async (params: ProposalListParams, ThunkAPI) => {
    try {
      const response = await api.get("/inventory/proposals", { params });
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const getProposal = createAsyncThunk(
  "stockProposal/getProposal",
  async (id: string, ThunkAPI) => {
    try {
      const response = await api.get(`/inventory/proposal/${encodeURIComponent(id)}`);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const createProposal = createAsyncThunk(
  "stockProposal/createProposal",
  async (body: CreateProposalValues, ThunkAPI) => {
    try {
      // Exact DTO: ValidationPipe forbids unknown fields — send only these.
      const payload: Record<string, unknown> = {
        itemId: body.itemId,
        kind: body.kind,
        qty: body.qty,
        unit: body.unit,
      };
      if (body.notes) payload.notes = body.notes;
      if (body.kind === "STOCK_IN" && body.unitPrice !== undefined) {
        payload.unitPrice = body.unitPrice;
      }
      if (body.kind === "ADJUSTMENT" && body.adjustmentDirection) {
        payload.adjustmentDirection = body.adjustmentDirection;
      }
      const response = await api.post("/inventory/proposal/create", payload);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const approveProposal = createAsyncThunk(
  "stockProposal/approveProposal",
  async (proposalId: string, ThunkAPI) => {
    try {
      const response = await api.post("/inventory/proposal/approve", { proposalId });
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const rejectProposal = createAsyncThunk(
  "stockProposal/rejectProposal",
  async (proposalId: string, ThunkAPI) => {
    try {
      const response = await api.post("/inventory/proposal/reject", { proposalId });
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);
