import api from "@/libs/axios";
import { createAsyncThunk } from "@reduxjs/toolkit";
import { ErrorResponse, handleError } from "../handleError";
import {
  buildFloorSectionListQuery,
  buildReservationListQuery,
  buildTableListQuery,
  buildWaitlistListQuery,
  type FloorSectionListFilters,
  type ReservationListFilters,
  type TableListFilters,
  type WaitlistListFilters,
} from "@/features/tables/query";
import type {
  FloorSectionCreatePayload,
  FloorSectionUpdatePayload,
  ReservationCreatePayload,
  ReservationUpdatePayload,
  TableCreatePayload,
  TableUpdatePayload,
  WaitlistCreatePayload,
  WaitlistUpdatePayload,
} from "@/features/tables/payloads";

/**
 * Dining-room endpoints (#277 tables / floor sections, #278 reservations and
 * waitlist) — the only place they are called.
 *
 * Every route is authenticated and capability-guarded (`tables:read` /
 * `tables:write`), so failures go through `handleError`: a dead session logs
 * out, everything else rejects with the envelope so the form can show the
 * overlap / capacity message.
 */

// ------------------------------------------------------------------- tables

export const getTables = createAsyncThunk(
  "tables/getTables",
  async (filters: TableListFilters | void, ThunkAPI) => {
    try {
      const response = await api.get("/table", {
        params: buildTableListQuery(filters ?? {}),
      });
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const createTable = createAsyncThunk(
  "tables/createTable",
  async (body: TableCreatePayload, ThunkAPI) => {
    try {
      const response = await api.post("/table/create", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const updateTable = createAsyncThunk(
  "tables/updateTable",
  async (body: TableUpdatePayload, ThunkAPI) => {
    try {
      const response = await api.post("/table/update", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const deleteTable = createAsyncThunk(
  "tables/deleteTable",
  async (id: string, ThunkAPI) => {
    try {
      const response = await api.delete(`/table/${encodeURIComponent(id)}`);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

// ----------------------------------------------------------- floor sections

export const getFloorSections = createAsyncThunk(
  "tables/getFloorSections",
  async (filters: FloorSectionListFilters | void, ThunkAPI) => {
    try {
      const response = await api.get("/table/floor-section", {
        params: buildFloorSectionListQuery(filters ?? {}),
      });
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const createFloorSection = createAsyncThunk(
  "tables/createFloorSection",
  async (body: FloorSectionCreatePayload, ThunkAPI) => {
    try {
      const response = await api.post("/table/floor-section/create", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const updateFloorSection = createAsyncThunk(
  "tables/updateFloorSection",
  async (body: FloorSectionUpdatePayload, ThunkAPI) => {
    try {
      const response = await api.post("/table/floor-section/update", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const deleteFloorSection = createAsyncThunk(
  "tables/deleteFloorSection",
  async (id: string, ThunkAPI) => {
    try {
      const response = await api.delete(
        `/table/floor-section/${encodeURIComponent(id)}`
      );
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

// ------------------------------------------------------------- reservations

export const getReservations = createAsyncThunk(
  "tables/getReservations",
  async (filters: ReservationListFilters | void, ThunkAPI) => {
    try {
      const response = await api.get("/reservation", {
        params: buildReservationListQuery(filters ?? {}),
      });
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const createReservation = createAsyncThunk(
  "tables/createReservation",
  async (body: ReservationCreatePayload, ThunkAPI) => {
    try {
      const response = await api.post("/reservation/create", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const updateReservation = createAsyncThunk(
  "tables/updateReservation",
  async (body: ReservationUpdatePayload, ThunkAPI) => {
    try {
      const response = await api.post("/reservation/update", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const deleteReservation = createAsyncThunk(
  "tables/deleteReservation",
  async (id: string, ThunkAPI) => {
    try {
      const response = await api.delete(
        `/reservation/${encodeURIComponent(id)}`
      );
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

// ----------------------------------------------------------------- waitlist

export const getWaitlist = createAsyncThunk(
  "tables/getWaitlist",
  async (filters: WaitlistListFilters | void, ThunkAPI) => {
    try {
      const response = await api.get("/waitlist", {
        params: buildWaitlistListQuery(filters ?? {}),
      });
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const createWaitlistEntry = createAsyncThunk(
  "tables/createWaitlistEntry",
  async (body: WaitlistCreatePayload, ThunkAPI) => {
    try {
      const response = await api.post("/waitlist/create", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const updateWaitlistEntry = createAsyncThunk(
  "tables/updateWaitlistEntry",
  async (body: WaitlistUpdatePayload, ThunkAPI) => {
    try {
      const response = await api.post("/waitlist/update", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const deleteWaitlistEntry = createAsyncThunk(
  "tables/deleteWaitlistEntry",
  async (id: string, ThunkAPI) => {
    try {
      const response = await api.delete(`/waitlist/${encodeURIComponent(id)}`);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);
