import { createSlice, SerializedError } from "@reduxjs/toolkit";
import { employeeLogin, login, logoutAPI, verifyOtp } from "./action";

export interface AuthState {
  isAuthenticated: boolean;
  pending: boolean;
  error: SerializedError | null;
}

const initialState: AuthState = {
  isAuthenticated: false,
  error: null,
  pending: false,
};

const authSlice = createSlice({
  name: "auth",
  initialState,
  reducers: {
    logout(state) {
      // Server already cleared/invalidated the HttpOnly cookies; here we only
      // drop client-side state. Tokens are never touched from JavaScript.
      state.isAuthenticated = false;
    },
    setAuthenticated(state) {
      // Session restore after reload: a valid cookie means authenticated.
      state.isAuthenticated = true;
    },
  },
  extraReducers(builder) {
    builder.addCase(login.pending, (state) => {
      state.pending = true;
      state.error = null;
    });
    builder.addCase(login.fulfilled, (state) => {
      state.pending = false;
      state.error = null;
      state.isAuthenticated = true;
    });
    builder.addCase(login.rejected, (state, action) => {
      state.pending = false;
      state.error = action.error;
    });

    builder.addCase(employeeLogin.pending, (state) => {
      state.pending = true;
      state.error = null;
    });
    builder.addCase(employeeLogin.fulfilled, (state) => {
      state.pending = false;
      state.error = null;
      state.isAuthenticated = true;
    });
    builder.addCase(employeeLogin.rejected, (state, action) => {
      state.pending = false;
      state.error = action.error;
    });

    builder.addCase(verifyOtp.pending, (state) => {
      state.pending = true;
      state.error = null;
    });
    builder.addCase(verifyOtp.fulfilled, (state) => {
      state.pending = false;
      state.error = null;
      state.isAuthenticated = true;
    });
    builder.addCase(verifyOtp.rejected, (state, action) => {
      state.pending = false;
      state.error = action.error;
    });

    builder.addCase(logoutAPI.pending, (state) => {
      state.pending = true;
      state.error = null;
    });
    builder.addCase(logoutAPI.fulfilled, (state) => {
      state.pending = false;
      state.error = null;
      state.isAuthenticated = false;
    });
    builder.addCase(logoutAPI.rejected, (state, action) => {
      // The click was "log out": a failed request (network/5xx) must not leave
      // the client looking signed in, or the login guard would bounce the user
      // straight back into the dashboard. A still-valid cookie re-authenticates
      // on the next guarded entry; 401 already clears both slices in handleError.
      state.pending = false;
      state.error = action.error;
      state.isAuthenticated = false;
    });
  },
});

export const { logout, setAuthenticated } = authSlice.actions;
export default authSlice.reducer;
