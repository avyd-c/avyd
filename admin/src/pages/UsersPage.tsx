import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Edit, Trash2, Search, ChevronDown, AlertTriangle, RefreshCw, Power } from "lucide-react";
import { api, unwrap, type ApiEnvelope } from "@/libs/api";
import { statusMessage } from "@/libs/status-message";
import {
  canConfirmDeactivation,
  deactivationReasonError,
  normalizeDeactivationReason,
} from "@/libs/deactivation-reason";
import { useUsersStore, type AdminUser } from "@/stores/users-store";
import { activeTone, roleTone } from "@/libs/page-state";
import { clampUserPage, createLatestRequest } from "@/libs/users-list";
import { Badge } from "@/components/Badge";
import ConfirmDialog from "@/components/ConfirmDialog";
import Pagination from "@/components/Pagination";
import { roleLabel } from "@/schemas/user";

const ROLE_OPTIONS = [
  { value: "all", label: "همه نقش‌ها" },
  { value: "admin", label: "ادمین" },
  { value: "user", label: "کاربر" },
];
const PAGE_SIZE = 10;

function useDebouncedValue<T>(value: T, delay = 400): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return debounced;
}

export default function UsersPage() {
  const { users, totalPages, pending, setUsers, setPending } = useUsersStore();
  const [page, setPage] = useState(1);
  const [searchTerm, setSearchTerm] = useState("");
  const debouncedSearch = useDebouncedValue(searchTerm);
  const [roleFilter, setRoleFilter] = useState("all");
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [deactivateTarget, setDeactivateTarget] = useState<AdminUser | null>(null);
  const [reason, setReason] = useState("");
  const [reasonTouched, setReasonTouched] = useState(false);
  const [deactivateError, setDeactivateError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // reset to first page when filters change
  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, roleFilter]);

  const requests = useRef(createLatestRequest());

  /**
   * The one list load, shared by the listing effect and the delete /
   * reactivate / deactivate refreshes. Each call takes a token and only the
   * newest token may paint rows, set the error or clear `pending`, so a slow
   * response for an older page or search can never overwrite the table.
   * A response that lands past the last page (a delete emptied it) moves
   * `page` down instead of painting an empty table whose pager is hidden.
   */
  const loadUsers = async (targetPage: number) => {
    const token = requests.current.start();
    setPending(true);
    setError(null);
    let clamped = false;
    try {
      const res = await api.get<ApiEnvelope<AdminUser[]>>("/admin/users", {
        params: { page: targetPage, limit: PAGE_SIZE, search: debouncedSearch, role: roleFilter },
      });
      if (!requests.current.isLatest(token)) return;
      const items = unwrap(res.data);
      const meta = res.data.meta;
      const total = meta?.total ?? (Array.isArray(items) ? items.length : 0);
      const pages = meta?.totalPages ?? Math.max(1, Math.ceil(total / PAGE_SIZE));
      const clampedPage = clampUserPage(targetPage, total, PAGE_SIZE);
      if (clampedPage !== targetPage) {
        // A delete emptied the last page: move `page` and let the effect load
        // it, instead of painting a false empty state with no pager.
        clamped = true;
        setPage(clampedPage);
        return;
      }
      setUsers(Array.isArray(items) ? items : [], pages);
    } catch (err) {
      if (requests.current.isLatest(token)) setError(statusMessage(err));
    } finally {
      // A stale response must not clear the pending flag of the newer request,
      // and a clamped one leaves it set for the follow-up load of the new page.
      if (!clamped && requests.current.isLatest(token)) setPending(false);
    }
  };

  useEffect(() => {
    void loadUsers(page);
    return () => requests.current.invalidate();
  }, [page, debouncedSearch, roleFilter]);

  const handleDeleteConfirm = () => {
    if (!selectedUserId || submitting) return;
    setSubmitting(true);
    setError(null);
    api
      .delete(`/admin/user/${selectedUserId}`)
      .then(() => {
        setSelectedUserId(null);
        return loadUsers(page);
      })
      .catch((err) => {
        setError(statusMessage(err));
        setSelectedUserId(null);
      })
      .finally(() => setSubmitting(false));
  };


  const handleReactivate = (userId: string) => {
    setSubmitting(true);
    setError(null);
    api
      .post(`/admin/user/${userId}`, { isActive: true })
      .then(() => {
        // The reload takes the shared request token, so an older in-flight
        // list response cannot overwrite it (and it cannot overwrite them).
        void loadUsers(page);
      })
      .catch((err) => setError(statusMessage(err)))
      .finally(() => setSubmitting(false));
  };

  const handlePowerClick = (user: AdminUser) => {
    if (user.isActive === false) {
      // Reactivation stays one click: no reason, no dialog.
      handleReactivate(user._id);
      return;
    }
    setDeactivateTarget(user);
    setReason("");
    setReasonTouched(false);
    setDeactivateError(null);
  };

  const closeDeactivateDialog = () => {
    setDeactivateTarget(null);
    setReason("");
    setReasonTouched(false);
    setDeactivateError(null);
  };

  const handleDeactivateConfirm = () => {
    if (!deactivateTarget || submitting) return;
    setReasonTouched(true);
    if (deactivationReasonError(reason)) return;
    setSubmitting(true);
    setDeactivateError(null);
    api
      .post(`/admin/user/${deactivateTarget._id}`, {
        isActive: false,
        reason: normalizeDeactivationReason(reason),
      })
      .then(() => {
        closeDeactivateDialog();
        // Same guarded reload as reactivate/delete.
        void loadUsers(page);
      })
      .catch((err) => setDeactivateError(statusMessage(err)))
      .finally(() => setSubmitting(false));
  };

  const reasonValidation = deactivationReasonError(reason);
  const showReasonValidation = reasonTouched && reasonValidation !== null;

  const isEmpty = !pending && users.length === 0 && !error;

  return (
    <>
      <ConfirmDialog
        isOpen={!!selectedUserId}
        title="حذف کاربر"
        description="آیا مطمئن هستید که می‌خواهید این کاربر را حذف کنید؟ این عملیات قابل بازگشت نیست."
        confirmText="بله، حذف کن"
        cancelText="لغو"
        pending={submitting}
        onConfirm={handleDeleteConfirm}
        onCancel={() => setSelectedUserId(null)}
      />

      <ConfirmDialog
        isOpen={!!deactivateTarget}
        title="غیرفعال‌سازی کاربر"
        confirmText="بله، غیرفعال کن"
        cancelText="لغو"
        confirmDisabled={!canConfirmDeactivation(reason, submitting)}
        onConfirm={handleDeactivateConfirm}
        onCancel={closeDeactivateDialog}
        description={
          <div className="space-y-3">
            <p>
              با غیرفعال‌سازی این کاربر همه نشست‌های فعال او بسته می‌شود
              {deactivateTarget ? ` (${deactivateTarget.name})` : ""}.
            </p>
            <div className="space-y-1">
              <label
                htmlFor="deactivation-reason"
                className="text-sm font-medium text-stone-700 dark:text-stone-300"
              >
                دلیل غیرفعال‌سازی
                <span className="text-red-500" aria-hidden="true">
                  {" "}
                  *
                </span>
              </label>
              <textarea
                id="deactivation-reason"
                aria-required="true"
                aria-invalid={showReasonValidation || undefined}
                rows={3}
                value={reason}
                onChange={(e) => {
                  setReason(e.target.value);
                  setReasonTouched(true);
                  setDeactivateError(null);
                }}
                placeholder="دلیل غیرفعال‌سازی حساب را بنویسید"
                className={`w-full py-2 px-3 rounded-xl border bg-white dark:bg-night-800 text-sm text-stone-900 dark:text-stone-100 transition motion-reduce:transition-none focus:outline-none focus:ring-2 focus:ring-ember-500 ${
                  showReasonValidation
                    ? "border-red-500"
                    : "border-stone-300 dark:border-white/10"
                }`}
              />
              {showReasonValidation && (
                <p className="text-red-500 text-sm">{reasonValidation}</p>
              )}
              {deactivateError && (
                <p className="text-red-500 text-sm">{deactivateError}</p>
              )}
            </div>
          </div>
        }
      />

      <div className="space-y-4">
        <div className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6">
          <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100 mb-4">
            مدیریت کاربران
          </h2>

          <div className="flex flex-wrap gap-2 mb-4">
            <div className="relative w-full sm:w-1/2">
              <Search
                size={18}
                className="absolute start-3 top-1/2 -translate-y-1/2 text-stone-400 dark:text-stone-500"
              />
              <input
                type="text"
                id="users-search"
                aria-label="جستجو"
                placeholder="جستجو..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full ps-10 pe-4 py-2 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none text-sm text-stone-900 dark:text-stone-100"
              />
            </div>

            <div className="relative w-full sm:w-40">
              <select
                id="users-role-filter"
                aria-label="فیلتر نقش"
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                className="w-full appearance-none py-2 px-3 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none text-sm text-stone-900 dark:text-stone-100"
              >
                {ROLE_OPTIONS.map((role) => (
                  <option key={role.value} value={role.value}>
                    {role.label}
                  </option>
                ))}
              </select>
              <ChevronDown
                size={16}
                className="absolute end-3 top-1/2 -translate-y-1/2 text-stone-400 dark:text-stone-500 pointer-events-none"
              />
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-4 flex flex-col sm:flex-row sm:items-center gap-3 rounded-xl border border-red-200 dark:border-red-500/20 bg-red-50 dark:bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-300"
            >
              <div className="flex items-center gap-2 flex-1">
                <AlertTriangle size={18} className="shrink-0" />
                <span>{error}</span>
              </div>
              <button
                type="button"
                onClick={() => void loadUsers(page)}
                className="inline-flex items-center gap-1 self-start sm:self-auto text-sm font-medium text-red-700 dark:text-red-300 hover:underline"
              >
                <RefreshCw size={16} />
                تلاش مجدد
              </button>
            </div>
          )}

          <div className="overflow-x-auto rounded-xl">
            <table className="w-full min-w-[640px] text-sm text-right">
              <thead className="text-xs uppercase text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-white/10">
                <tr>
                  <th className="px-4 py-3">نام</th>
                  <th className="px-4 py-3">شماره تلفن</th>
                  <th className="px-4 py-3">نقش</th>
                  <th className="px-4 py-3">وضعیت</th>
                  <th className="px-4 py-3 text-center">اکشن</th>
                </tr>
              </thead>
              <tbody>
                {pending ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="text-center py-6 text-stone-500 dark:text-stone-400"
                    >
                      در حال دریافت...
                    </td>
                  </tr>
                ) : (
                  <>
                    {users.map((user) => (
                      <tr
                        key={user._id}
                        className="border-b border-stone-100 dark:border-white/5 hover:bg-stone-50 dark:hover:bg-white/5 transition-colors motion-reduce:transition-none"
                      >
                        <td className="px-4 py-3 font-medium text-stone-900 dark:text-stone-100">
                          {user.name}
                        </td>
                        <td className="px-4 py-3 text-stone-600 dark:text-stone-300">
                          {user.phonenumber}
                        </td>
                        <td className="px-4 py-3">
                          <Badge tone={roleTone(user.role)}>
                            {roleLabel(user.role)}
                          </Badge>
                        </td>
                        <td className="px-4 py-3">
                          <Badge tone={activeTone(user.isActive !== false)}>
                            {user.isActive === false ? "غیرفعال" : "فعال"}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 flex justify-center gap-3">
                          <Link
                            to={`/users/${user._id}`}
                            className="p-2 rounded-lg hover:bg-ember-500/10 text-ember-600 dark:text-ember-100 transition motion-reduce:transition-none"
                            aria-label="ویرایش"
                          >
                            <Edit size={18} />
                          </Link>
                          <button
                            type="button"
                            className="p-2 rounded-lg hover:bg-green-500/10 text-green-600 dark:text-green-400 transition motion-reduce:transition-none disabled:opacity-40 disabled:cursor-not-allowed"
                            onClick={() => handlePowerClick(user)}
                            disabled={submitting || pending}
                            aria-label={user.isActive === false ? "فعال‌سازی" : "غیرفعال‌سازی"}
                            title={user.isActive === false ? "فعال‌سازی" : "غیرفعال‌سازی"}
                          >
                            <Power size={18} />
                          </button>
                          <button
                            type="button"
                            className="p-2 rounded-lg hover:bg-red-500/10 text-red-600 dark:text-red-400 transition motion-reduce:transition-none disabled:opacity-40 disabled:cursor-not-allowed"
                            onClick={() => setSelectedUserId(user._id)}
                            disabled={submitting || pending}
                            aria-label="حذف"
                          >
                            <Trash2 size={18} />
                          </button>
                        </td>
                      </tr>
                    ))}
                    {isEmpty && (
                      <tr>
                        <td
                          colSpan={5}
                          className="text-center py-6 text-stone-500 dark:text-stone-400"
                        >
                          کاربری پیدا نشد
                        </td>
                      </tr>
                    )}
                  </>
                )}
              </tbody>
            </table>

            <Pagination
              currentPage={page}
              totalPages={totalPages}
              onPageChange={(p: number) => setPage(p)}
            />
          </div>
        </div>
      </div>
    </>
  );
}
