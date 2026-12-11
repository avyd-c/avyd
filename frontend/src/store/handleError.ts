import { GetThunkAPI } from "@reduxjs/toolkit";
import { AppDispatch, RootState } from ".";
import { isSessionDeadError } from "@/libs/session-error";
import { logout } from "./auth/authSlice";
import { setUser } from "./user/userSlice";

export interface ErrorResponse {
  response?: {
    status?: number;
    data?: unknown;
    message?: string;
  };
}

export function handleError(
  error: ErrorResponse,
  thunkAPI: GetThunkAPI<{
    state: RootState;
    dispatch: AppDispatch;
    rejectValue: unknown;
  }>
) {
  if (isSessionDeadError(error)) {
    thunkAPI.dispatch(logout());
    thunkAPI.dispatch(setUser(null));
  }

  // Reject with the whole envelope (not just its message) so callers can
  // read `errors[]` for per-field mapping via getApiFieldErrors /
  // applyFieldErrors. getApiMessage still extracts the display string.
  return thunkAPI.rejectWithValue(
    error.response?.data ?? "خطای ناشناخته رخ داد."
  );
}
