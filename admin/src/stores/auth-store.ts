import { create } from "zustand";
import { api, unwrap } from "@/libs/api";
import { useUsersStore } from "./users-store";
import { useCouponsStore } from "./coupons-store";
import { useSubscriptionsStore } from "./subscriptions-store";
import { usePlansStore } from "./plans-store";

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

  async login(phonenumber, password) {
    set({ pending: true });
    try {
      const res = await api.post("/auth/login-with-password", {
        phonenumber,
        password,
      });
      const data = unwrap<{ user: AuthUser }>(res.data);
      set({ user: data.user });
    } finally {
      set({ pending: false });
    }
  },

  clearSession() {
    set({ user: null, pending: false });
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
  },

  async logout() {
    try {
      await api.post("/auth/logout", {});
    } finally {
      get().clearSession();
    }
  },

  async fetchMe() {
    set({ pending: true });
    try {
      const res = await api.get("/auth/me");
      const data = unwrap<{ user: AuthUser }>(res.data);
      set({ user: data.user });
      return true;
    } catch {
      // 401 (refresh already failed inside the interceptor) or any auth
      // error means there is no admin session — the guard redirects.
      get().clearSession();
      return false;
    } finally {
      set({ pending: false });
    }
  },
}));
