import { create } from "zustand";
import { api, unwrap, type ApiEnvelope } from "@/libs/api";
import { statusMessage } from "@/libs/status-message";
import {
  buildSubscriptionUpdatePayload,
  mergeSubscriptionRow,
} from "@/libs/subscription-form";
import type {
  AdminSubscription,
  UpdateSubscriptionValues,
} from "@/schemas/subscription";

interface SubscriptionsState {
  subscriptions: AdminSubscription[];
  totalPages: number;
  pending: boolean;
  error: string | null;
  requestId: number;
  fetchSubscriptions: (page: number, limit: number) => Promise<boolean>;
  deleteSubscription: (id: string) => Promise<string | null>;
  /**
   * POST /admin/subscription/update with exactly the fields the admin changed.
   * Resolves with the server's Persian success message, or `null` on failure
   * (the reason is in `error`). The row is only replaced after a successful
   * response — a failed update leaves the list untouched.
   */
  updateSubscription: (values: UpdateSubscriptionValues) => Promise<string | null>;
}

export const useSubscriptionsStore = create<SubscriptionsState>((set, get) => ({
  subscriptions: [],
  totalPages: 0,
  pending: false,
  error: null,
  requestId: 0,

  async fetchSubscriptions(page, limit) {
    const token = get().requestId + 1;
    set({ requestId: token, pending: true, error: null });
    try {
      const res = await api.get<ApiEnvelope<AdminSubscription[]>>("/admin/subscriptions", {
        params: { page, limit },
      });
      if (get().requestId !== token) return false;
      const data = unwrap(res.data);
      const meta = res.data.meta;
      const total = meta?.total ?? (Array.isArray(data) ? data.length : 0);
      const pages = meta?.totalPages ?? Math.max(1, Math.ceil(total / limit));
      set({ subscriptions: Array.isArray(data) ? data : [], totalPages: pages });
      return true;
    } catch (err) {
      if (get().requestId !== token) return false;
      set({ error: statusMessage(err) });
      return false;
    } finally {
      if (get().requestId === token) set({ pending: false });
    }
  },

  async updateSubscription(values) {
    set({ pending: true, error: null });
    try {
      // Exactly AdminUpdateSubscriptionDto: unknown keys are stripped before
      // the request leaves the panel (the backend pipe forbids them).
      const body = buildSubscriptionUpdatePayload(values);
      const res = await api.post<ApiEnvelope<AdminSubscription>>(
        "/admin/subscription/update",
        body,
      );
      const updated = unwrap(res.data);
      set((state) => ({
        subscriptions: state.subscriptions.map((row) =>
          row.id === values.id ? mergeSubscriptionRow(row, updated) : row,
        ),
      }));
      return res.data?.message ?? "به‌روزرسانی شد";
    } catch (err) {
      set({ error: statusMessage(err) });
      return null;
    } finally {
      set({ pending: false });
    }
  },

  async deleteSubscription(id) {
    set({ pending: true, error: null });
    try {
      const res = await api.delete<ApiEnvelope<void>>(`/admin/subscription/${id}`);
      set((state) => ({
        subscriptions: state.subscriptions.filter((row) => row.id !== id),
      }));
      return res.data?.message ?? "حذف شد";
    } catch (err) {
      set({ error: statusMessage(err) });
      return null;
    } finally {
      set({ pending: false });
    }
  },
}));
