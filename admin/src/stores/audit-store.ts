import { create } from "zustand";
import {
  api,
  getHttpStatus,
  unwrap,
  type ApiEnvelope,
} from "@/libs/api";
import { statusMessage } from "@/libs/status-message";
import {
  buildAuditQuery,
  type AuditLog,
  type AuditQueryInput,
} from "@/libs/audit";

interface AuditState {
  logs: AuditLog[];
  total: number;
  totalPages: number;
  pending: boolean;
  error: string | null;
  /** HTTP status of the last failure: the page renders a dedicated 403 state. */
  status: number | undefined;
  fetchAuditLogs: (query: AuditQueryInput) => Promise<boolean>;
}

/**
 * One page of the platform audit log (#207), read through the one HTTP client
 * in `@/libs/api`. Server state only: the page owns the filter form and the
 * selected row. Not persisted — history is re-read from the server on every
 * visit, and there is nothing here to write.
 */
export const useAuditStore = create<AuditState>((set) => {
  // Two quick filter changes must not let an older response overwrite the
  // newer list: only the latest request may commit.
  let requestSeq = 0;

  return {
    logs: [],
    total: 0,
    totalPages: 0,
    pending: false,
    error: null,
    status: undefined,

    async fetchAuditLogs(query) {
      const seq = ++requestSeq;
      set({ pending: true, error: null, status: undefined });
      try {
        const res = await api.get<ApiEnvelope<AuditLog[]>>("/audit", {
          params: buildAuditQuery(query),
        });
        if (seq !== requestSeq) return false;
        const items = unwrap(res.data);
        const rows = Array.isArray(items) ? items : [];
        const meta = res.data.meta;
        const total = meta?.total ?? rows.length;
        const limit = query.limit && query.limit > 0 ? query.limit : 20;
        const totalPages =
          meta?.totalPages ?? Math.max(1, Math.ceil(total / limit));
        set({ logs: rows, total, totalPages });
        return true;
      } catch (err) {
        if (seq !== requestSeq) return false;
        set({ error: statusMessage(err), status: getHttpStatus(err) });
        return false;
      } finally {
        // A stale request must not clear the pending flag of the newer one.
        if (seq === requestSeq) set({ pending: false });
      }
    },
  };
});
