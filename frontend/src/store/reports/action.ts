import api from "@/libs/axios";
import { createAsyncThunk } from "@reduxjs/toolkit";
import { ErrorResponse, handleError } from "../handleError";
import { reportParams } from "@/features/reports/range";
import { profitLossParams } from "@/features/reports/profit-loss";
import type { ReportSection } from "@/features/reports/types";

/** Query for `GET /reports/overview`; every field is optional. */
export interface ReportsOverviewArgs {
  from?: unknown;
  to?: unknown;
  include?: ReportSection[];
}

/**
 * Centralised reports overview — one read over the owner's selected sections,
 * optionally bounded by a shared `from`/`to` window.
 *
 * `include` is always sent as ONE comma-joined string (`reportParams`), never
 * as an array: axios would emit `include[]=…` and the backend's strict
 * `whitelist + forbidNonWhitelisted` pipe answers 400. Authenticated, so a 401
 * goes through `handleError` like the rest of the dashboard.
 */
export const getReportsOverview = createAsyncThunk(
  "reports/getReportsOverview",
  async (args: ReportsOverviewArgs | void, ThunkAPI) => {
    try {
      // `args` is `void` when dispatched with no argument; narrow before
      // touching its fields so `void` never reaches a property access.
      const params = args
        ? reportParams(
            { from: args.from, to: args.to },
            args.include ?? []
          )
        : {};
      const response = await api.get("/reports/overview", { params });
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

/** The range of one profit-and-loss statement; both ends are required. */
export interface ProfitLossArgs {
  from?: unknown;
  to?: unknown;
}

/**
 * `GET /reports/profit-loss` (#272) — the statement for one window.
 *
 * The range is normalised by `profitLossParams`: an unparseable side is
 * dropped, never sent as a blank query key. The page validates the window
 * first (`profitLossRangeError`), because the backend requires both ends.
 */
export const getProfitLoss = createAsyncThunk(
  "reports/getProfitLoss",
  async (args: ProfitLossArgs, ThunkAPI) => {
    try {
      const response = await api.get("/reports/profit-loss", {
        params: profitLossParams(args),
      });
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

/**
 * The same statement as a CSV download. The endpoint takes over the reply
 * (`@Res()`), so the body is a Blob and the caller owns the anchor download;
 * a JSON error still arrives as a Blob, which is why the component toasts a
 * generic failure instead of parsing it.
 */
export const exportProfitLoss = createAsyncThunk(
  "reports/exportProfitLoss",
  async (args: ProfitLossArgs, ThunkAPI) => {
    try {
      const response = await api.get("/reports/profit-loss/export", {
        params: profitLossParams(args),
        responseType: "blob",
      });
      return response.data as Blob;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);
