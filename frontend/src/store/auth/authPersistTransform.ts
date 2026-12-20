import { createTransform } from "redux-persist";
import type { AuthState } from "./authSlice";

/**
 * Persist only the durable session fact, never request state: a reload can
 * land while login / employeeLogin / verifyOtp is in flight, and a rehydrated
 * `pending: true` would disable every control on the login page with no thunk
 * left to clear it (issue #465). An error describes a request in this tab, so
 * it never survives either. The outbound side also heals localStorage that
 * was already written with `pending: true` before this transform existed.
 */
export const authPersistTransform = createTransform<
  AuthState,
  Partial<AuthState>
>(
  (inbound) => ({ isAuthenticated: inbound.isAuthenticated }),
  (outbound) => ({
    isAuthenticated: outbound?.isAuthenticated ?? false,
    pending: false,
    error: null,
  }),
  { whitelist: ["auth"] }
);
