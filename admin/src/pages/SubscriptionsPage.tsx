import { useEffect, useState } from "react";
import { toast } from "react-toastify";
import {
  CreditCard,
  Trash2,
  AlertTriangle,
  RefreshCw,
  Edit,
} from "lucide-react";
import ConfirmDialog from "@/components/ConfirmDialog";
import Modal from "@/components/Modal";
import Pagination from "@/components/Pagination";
import { Badge } from "@/components/Badge";
import { EditSubscriptionForm } from "@/components/EditSubscriptionForm";
import {
  isEditableSubscriptionStatus,
  subscriptionStatusLabel,
  subscriptionStatusTone,
} from "@/libs/page-state";
import {
  clampSubscriptionsPage,
  useSubscriptionsStore,
} from "@/stores/subscriptions-store";
import { usePlansStore } from "@/stores/plans-store";
import { formatNumber, formatPrice } from "@/libs/format";
import type { AdminSubscription } from "@/schemas/subscription";

const PAGE_SIZE = 10;

export default function SubscriptionsPage() {
  const { subscriptions, totalPages, pending, error, fetchSubscriptions, deleteSubscription, updateSubscription } =
    useSubscriptionsStore();
  const fetchPlans = usePlansStore((state) => state.fetchPlans);
  const [page, setPage] = useState(1);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [editing, setEditing] = useState<AdminSubscription | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const load = (targetPage: number) => {
    void fetchSubscriptions(targetPage, PAGE_SIZE);
  };

  useEffect(() => {
    load(page);
  }, [page]);

  // The edit form's plan select reads the shared plan list; the plan API is
  // the source of truth for names/prices, so re-read it on every visit.
  useEffect(() => {
    void fetchPlans();
  }, [fetchPlans]);

  const handleDeleteConfirm = async () => {
    if (!deletingId) return;
    setSubmitting(true);
    const msg = await deleteSubscription(deletingId);
    setDeletingId(null);
    setSubmitting(false);
    if (msg) {
      toast.success(msg);
      const state = useSubscriptionsStore.getState();
      const clamped = clampSubscriptionsPage(
        page,
        state.totalPages,
        state.subscriptions.length,
      );
      // The page effect loads the clamped page; fetching it here too would
      // request the list twice.
      if (clamped !== page) setPage(clamped);
      else await fetchSubscriptions(page, PAGE_SIZE);
    } else {
      toast.error(
        useSubscriptionsStore.getState().error ?? "خطا در حذف اشتراک",
      );
    }
  };

  const isEmpty = !pending && subscriptions.length === 0 && !error;

  return (
    <>
      <ConfirmDialog
        isOpen={!!deletingId}
        title="حذف اشتراک"
        description="آیا مطمئن هستید که می‌خواهید این اشتراک را حذف کنید؟ این عملیات قابل بازگشت نیست."
        confirmText="بله، حذف کن"
        cancelText="لغو"
        pending={submitting}
        onConfirm={handleDeleteConfirm}
        onCancel={() => setDeletingId(null)}
      />

      <Modal
        isOpen={editing !== null}
        onClose={() => setEditing(null)}
        title="ویرایش اشتراک"
        maxWidth="max-w-2xl"
        canClose={!pending}
      >
        {editing && (
          <EditSubscriptionForm
            key={editing.id}
            row={editing}
            onClose={() => setEditing(null)}
          />
        )}
      </Modal>

      <div className="space-y-4">
        <div className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2 min-w-0">
              <CreditCard className="w-5 h-5 text-ember-500 dark:text-ember-100 shrink-0" />
              <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100 truncate">
                مدیریت اشتراک‌ها
              </h2>
            </div>
            <button
              type="button"
              onClick={() => load(page)}
              disabled={pending}
              className="inline-flex items-center gap-1 self-start sm:self-auto px-3 py-2 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-white/5 transition motion-reduce:transition-none disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <RefreshCw size={16} />
              به‌روزرسانی
            </button>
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
                onClick={() => load(page)}
                className="inline-flex items-center gap-1 self-start sm:self-auto text-sm font-medium text-red-700 dark:text-red-300 hover:underline"
              >
                <RefreshCw size={16} />
                تلاش مجدد
              </button>
            </div>
          )}

          <div className="overflow-x-auto rounded-xl">
            <table className="w-full min-w-[900px] text-sm text-right">
              <thead className="text-xs uppercase text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-white/10">
                <tr>
                  <th className="px-4 py-3">کاربر</th>
                  <th className="px-4 py-3">پلن</th>
                  <th className="px-4 py-3">وضعیت</th>
                  <th className="px-4 py-3">مدت (ماه)</th>
                  <th className="px-4 py-3">پرداختی</th>
                  <th className="px-4 py-3">شروع</th>
                  <th className="px-4 py-3">پایان</th>
                  <th className="px-4 py-3 text-center">اکشن</th>
                </tr>
              </thead>
              <tbody>
                {pending ? (
                  <tr>
                    <td
                      colSpan={8}
                      className="text-center py-6 text-stone-500 dark:text-stone-400"
                    >
                      در حال دریافت...
                    </td>
                  </tr>
                ) : (
                  <>
                    {subscriptions.map((row) => (
                      <tr
                        key={row.id}
                        className="border-b border-stone-100 dark:border-white/5 hover:bg-stone-50 dark:hover:bg-white/5 transition-colors motion-reduce:transition-none"
                      >
                        <td className="px-4 py-3 font-medium text-stone-900 dark:text-stone-100">
                          {row.user?.name ?? "—"}
                          {row.user?.phonenumber ? (
                            <span className="block text-xs text-stone-500 dark:text-stone-400" dir="ltr">
                              {row.user.phonenumber}
                            </span>
                          ) : null}
                        </td>
                        <td className="px-4 py-3 text-stone-600 dark:text-stone-300">
                          {row.plan?.name ?? "—"}
                          {row.planKey ? (
                            <span className="block text-xs text-stone-500 dark:text-stone-400" dir="ltr">
                              {row.planKey}
                            </span>
                          ) : null}
                        </td>
                        <td className="px-4 py-3">
                          <Badge tone={subscriptionStatusTone(row.status ?? "")}>
                            {subscriptionStatusLabel(row.status)}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-stone-600 dark:text-stone-300">
                          {formatNumber(row.durationInMonths)}
                        </td>
                        <td className="px-4 py-3 text-stone-600 dark:text-stone-300 whitespace-nowrap">
                          {formatPrice(row.pricePaid)}
                        </td>
                        <td className="px-4 py-3 text-stone-600 dark:text-stone-300 text-xs">
                          {row.startDate ? new Date(row.startDate).toLocaleDateString("fa-IR") : "—"}
                        </td>
                        <td className="px-4 py-3 text-stone-600 dark:text-stone-300 text-xs">
                          {row.endDate ? new Date(row.endDate).toLocaleDateString("fa-IR") : "—"}
                        </td>
                        <td className="px-4 py-3 text-center">
                          <div className="flex items-center justify-center gap-2">
                            {isEditableSubscriptionStatus(row.status) ? (
                              <select
                                value={row.status ?? "pending"}
                                disabled={submitting || pending}
                                aria-label="تغییر وضعیت اشتراک"
                                onChange={(e) => {
                                  const value = e.target.value as "pending" | "completed" | "failed";
                                  setSubmitting(true);
                                  void updateSubscription({ id: row.id, status: value }).then((msg) => {
                                    setSubmitting(false);
                                    if (msg) {
                                      toast.success(msg);
                                      void load(page);
                                    } else {
                                      toast.error(
                                        useSubscriptionsStore.getState().error ??
                                          "خطا در به‌روزرسانی اشتراک",
                                      );
                                    }
                                  });
                                }}
                                className="text-sm rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-stone-800 dark:text-stone-100 focus:ring-ember-500 focus:ring-2 focus:outline-none px-2 py-1"
                              >
                                <option value="pending">در انتظار</option>
                                <option value="completed">تکمیل شده</option>
                                <option value="failed">ناموفق</option>
                              </select>
                            ) : (
                              <span className="text-xs text-stone-500 dark:text-stone-400">
                                وضعیت نهایی
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => setEditing(row)}
                              disabled={submitting || pending}
                              aria-label="ویرایش اشتراک"
                              title="ویرایش اشتراک"
                              className="p-2 rounded-lg hover:bg-ember-500/10 text-ember-600 dark:text-ember-100 transition motion-reduce:transition-none disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                              <Edit size={18} />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeletingId(row.id)}
                              disabled={submitting || pending}
                              aria-label="حذف اشتراک"
                              className="p-2 rounded-lg hover:bg-red-500/10 text-red-600 dark:text-red-400 transition motion-reduce:transition-none disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                              <Trash2 size={18} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                    {isEmpty && (
                      <tr>
                        <td
                          colSpan={8}
                          className="text-center py-6 text-stone-500 dark:text-stone-400"
                        >
                          اشتراکی یافت نشد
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
