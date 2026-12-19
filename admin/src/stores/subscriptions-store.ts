import { create } from "zustand";
import { api, unwrap, type ApiEnvelope } from "@/libs/api";
import { clampPage } from "@/libs/page-state";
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

/**
 * The page to show after a successful delete. `totalPages` in the store
 * predates the delete, so an emptied page is treated as one shorter: when the
 * last row of the last page goes, the page moves back instead of repainting a
 * phantom empty table. A page that still has rows stays put, and a middle page
 * that emptied also stays put because the next page's rows shift up into it.
 *
 * Callers load exactly once: `clamped === page` means reload it directly,
 * otherwise set the page and let the `[page]` effect load it.
 */
export function clampSubscriptionsPage(
  page: number,
  totalPages: number,
  remainingRowsOnPage: number,
): number {
  const effectiveTotalPages =
    remainingRowsOnPage === 0 ? totalPages - 1 : totalPages;
  return clampPage(page, effectiveTotalPages);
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
