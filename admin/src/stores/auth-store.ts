import { create } from "zustand";
import { api, getErrorMessage, unwrap } from "@/libs/api";
import { isSessionDeadError } from "@/libs/session-error";
import { ADMIN_ONLY_MESSAGE, isAdminRole } from "@/libs/auth-guard";
import { useUsersStore } from "./users-store";
import { useCouponsStore } from "./coupons-store";
import { useSubscriptionsStore } from "./subscriptions-store";
import { usePlansStore } from "./plans-store";
import { useBlogStore } from "./blog-store";

export interface AuthUser {
  _id: string;
  name: string;
  phonenumber: string;
  role: string;
  businessName?: string;
}

interface AuthState {
  user: AuthUser | null;
  pending: boolean;
  error: string | null;
  login: (phonenumber: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  fetchMe: () => Promise<boolean>;
  clearSession: () => void;
}

/**
 * Admin auth client state. Cookies are the source of truth (HttpOnly, JS
 * never reads them) — this store only mirrors the logged-in admin so the
 * route guard can react. Not persisted: every boot re-validates via /auth/me.
 */
export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  pending: true,
  error: null,

  async login(phonenumber, password) {
    set({ pending: true });
    try {
      const res = await api.post("/auth/login-with-password", {
        phonenumber,
        password,
      });
      const data = unwrap<{ user: AuthUser }>(res.data);
      if (!isAdminRole(data.user?.role)) {
        // A successful login for a non-admin still sets HttpOnly cookies.
        // Kill that session server-side, drop the local mirror, and never let
        // the login page redirect a non-admin into the panel.
        try {
          await api.post("/auth/logout", {});
        } catch {
          // A dead/expired cookie cannot be logged out; clearing locally is
          // still enough to keep the guard from admitting it.
        } finally {
          get().clearSession();
        }
        throw new Error(ADMIN_ONLY_MESSAGE);
      }
      set({ user: data.user, error: null });
    } finally {
      set({ pending: false });
    }
  },

  clearSession() {
    set({ user: null, pending: false, error: null });
    useUsersStore.setState({ users: [], totalPages: 0, pending: false });
    useCouponsStore.setState({
      coupons: [],
      totalPages: 0,
      pending: false,
      error: null,
    });
    useSubscriptionsStore.setState({
      subscriptions: [],
      totalPages: 0,
      pending: false,
      error: null,
    });
    usePlansStore.setState({ plans: [], pending: false, error: null });
    useBlogStore.getState().resetBlog();
  },

  async logout() {
    try {
      await api.post("/auth/logout", {});
    } finally {
      get().clearSession();
    }
  },

  async fetchMe() {
    set({ pending: true, error: null });
    try {
      const res = await api.get("/auth/me");
      const data = unwrap<{ user: AuthUser }>(res.data);
      set({ user: data.user, error: null });
      return true;
    } catch (error) {
      if (isSessionDeadError(error)) {
        // 401 survived the interceptor's single refresh-and-retry: no admin
        // session remains, so the guard redirects to login.
        get().clearSession();
      } else {
        // 429/5xx/network: the cookie may still be valid. Keep the user and
        // surface a retryable error instead of logging the admin out.
        set({ error: getErrorMessage(error) });
      }
      return false;
    } finally {
      set({ pending: false });
    }
  },
}));
