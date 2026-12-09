import api from "@/libs/axios";
import { createAsyncThunk } from "@reduxjs/toolkit";
import { ErrorResponse, handleError } from "../handleError";
import { reportParams } from "@/features/reports/range";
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
