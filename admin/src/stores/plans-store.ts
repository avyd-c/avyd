import { create } from "zustand";
import { api, unwrap, type ApiEnvelope } from "@/libs/api";
import { statusMessage } from "@/libs/status-message";
import type { Plan, UpdatePlanValues } from "@/schemas/plan";

interface PlansState {
  plans: Plan[];
  pending: boolean;
  error: string | null;
  fetchPlans: () => Promise<boolean>;
  updatePlan: (values: UpdatePlanValues) => Promise<string | null>;
}

/**
 * The three subscription plans, read and updated in place. Same shape as
 * auth-store: the list plus a `pending` flag and a Persian `error`, with the
 * HTTP calls going through the one client in `@/libs/api`. Not persisted —
 * every visit re-reads the server, which is the source of truth for pricing.
 */
export const usePlansStore = create<PlansState>((set) => ({
  plans: [],
  pending: false,
  error: null,

  /** GET /admin/plans — all plans, inactive ones included. */
  async fetchPlans() {
    set({ pending: true, error: null });
    try {
      const res = await api.get<ApiEnvelope<Plan[]>>("/admin/plans");
      const data = unwrap(res.data);
      set({ plans: Array.isArray(data) ? data : [] });
      return true;
    } catch (err) {
      // Keep whatever is already on screen: a transient failure should not
      // wipe the list the admin is reading.
      set({ error: statusMessage(err) });
      return false;
    } finally {
      set({ pending: false });
    }
  },

  /**
   * POST /admin/plans/update and swap the saved row in place. Resolves with
   * the server's Persian success message, or `null` when it failed — the
   * reason is in `error` (read it with `usePlansStore.getState().error`).
   */
  async updatePlan(values) {
    set({ pending: true, error: null });
    try {
      // Exactly AdminUpdatePlanDto. `key`, `sortOrder` and `limits` are NOT in
      // the DTO and the global ValidationPipe forbids unknown fields (400).
      const res = await api.post<ApiEnvelope<Plan>>("/admin/plans/update", {
        id: values.id,
        name: values.name,
        description: values.description,
        price: values.price,
        isActive: values.isActive,
      });
      const plan = unwrap(res.data);
      set((state) => ({
        plans: state.plans.map((row) => (row.id === plan.id ? plan : row)),
      }));
      return res.data?.message ?? "ذخیره شد";
    } catch (err) {
      set({ error: statusMessage(err) });
      return null;
    } finally {
      set({ pending: false });
    }
  },
}));
