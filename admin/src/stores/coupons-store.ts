import { create } from "zustand";
import { api, unwrap, type ApiEnvelope } from "@/libs/api";
import { statusMessage } from "@/libs/status-message";
import { toUpdatePayload } from "@/libs/coupon-form";
import type {
  Coupon,
  CreateCouponValues,
  UpdateCouponValues,
} from "@/schemas/coupon";

interface CouponsState {
  coupons: Coupon[];
  totalPages: number;
  pending: boolean;
  error: string | null;
  requestId: number;
  fetchCoupons: (page?: number, limit?: number) => Promise<boolean>;
  createCoupon: (values: CreateCouponValues) => Promise<string | null>;
  updateCoupon: (values: UpdateCouponValues) => Promise<string | null>;
  deleteCoupon: (id: string) => Promise<string | null>;
}

export const useCouponsStore = create<CouponsState>((set, get) => ({
  coupons: [],
  totalPages: 0,
  pending: false,
  error: null,
  requestId: 0,

  async fetchCoupons(page = 1, limit = 10) {
    const token = get().requestId + 1;
    set({ requestId: token, pending: true, error: null });
    try {
      const res = await api.get<ApiEnvelope<Coupon[]>>("/admin/discounts", {
        params: { page, limit },
      });
      if (get().requestId !== token) return false;
      const data = unwrap(res.data);
      const meta = res.data.meta;
      const total = meta?.total ?? (Array.isArray(data) ? data.length : 0);
      const pages = meta?.totalPages ?? Math.max(1, Math.ceil(total / limit));
      set({
        coupons: Array.isArray(data) ? data : [],
        totalPages: pages,
      });
      return true;
    } catch (err) {
      if (get().requestId !== token) return false;
      set({ error: statusMessage(err) });
      return false;
    } finally {
      if (get().requestId === token) set({ pending: false });
    }
  },

  async createCoupon(values) {
    set({ pending: true, error: null });
    try {
      const payload: Record<string, unknown> = {
        code: values.code,
        type: values.type,
        value: values.value,
        applicablePlans: values.applicablePlans ?? [],
        applicableToOrders: values.applicableToOrders ?? false,
        isActive: values.isActive ?? true,
      };
      if (values.maxUses != null) payload.maxUses = values.maxUses;
      if (values.expiresAt) payload.expiresAt = values.expiresAt;
      const res = await api.post<ApiEnvelope<Coupon>>("/admin/discount/create", payload);
      const coupon = unwrap(res.data);
      set((state) => ({ coupons: [coupon, ...state.coupons] }));
      return res.data?.message ?? "ایجاد شد";
    } catch (err) {
      set({ error: statusMessage(err) });
      return null;
    } finally {
      set({ pending: false });
    }
  },

  /**
   * POST /admin/discount/update with exactly UpdateDiscountDto. The row is
   * swapped only after the server confirms, so a failed update never leaves an
   * optimistic success state on screen. `usedCount` cannot enter the body:
   * `toUpdatePayload` copies only the DTO fields.
   */
  async updateCoupon(values) {
    set({ pending: true, error: null });
    try {
      const payload = toUpdatePayload(values);
      const res = await api.post<ApiEnvelope<Coupon>>("/admin/discount/update", payload);
      const coupon = unwrap(res.data);
      set((state) => ({
        coupons: state.coupons.map((c) =>
          c.id === payload.id ? { ...c, ...coupon } : c,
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

  async deleteCoupon(id) {
    set({ pending: true, error: null });
    try {
      const res = await api.delete<ApiEnvelope<void>>(`/admin/discount/${id}`);
      set((state) => ({ coupons: state.coupons.filter((c) => c.id !== id) }));
      return res.data?.message ?? "حذف شد";
    } catch (err) {
      set({ error: statusMessage(err) });
      return null;
    } finally {
      set({ pending: false });
    }
  },
}));
