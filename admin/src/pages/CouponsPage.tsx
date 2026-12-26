import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Edit,
  Plus,
  Power,
  RefreshCw,
  Ticket,
  Trash2,
} from "lucide-react";
import ConfirmDialog from "@/components/ConfirmDialog";
import Modal from "@/components/Modal";
import Pagination from "@/components/Pagination";
import { Badge } from "@/components/Badge";
import { activeTone, clampPage } from "@/libs/page-state";
import { CreateCouponForm } from "@/components/CreateCouponForm";
import { useCouponsStore } from "@/stores/coupons-store";
import { applicablePlansLabel } from "@/libs/coupon-form";
import { formatNumber } from "@/libs/format";
import { toast } from "react-toastify";
import type { Coupon } from "@/schemas/coupon";

const PAGE_SIZE = 10;
const COLUMN_COUNT = 8;

export default function CouponsPage() {
  const {
    coupons,
    totalPages,
    pending,
    error,
    fetchCoupons,
    deleteCoupon,
    updateCoupon,
  } = useCouponsStore();
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Coupon | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    void fetchCoupons(page, PAGE_SIZE);
  }, [fetchCoupons, page]);

  const handleDeleteConfirm = async () => {
    if (!deletingId) return;
    setSubmitting(true);
    const msg = await deleteCoupon(deletingId);
    setDeletingId(null);
    setSubmitting(false);
    if (msg) {
      toast.success(msg);
      const totalPages = useCouponsStore.getState().totalPages;
      const clamped = clampPage(page, totalPages);
      // The page effect loads the clamped page; fetching it here too would
      // request the list twice (three times when the page changes).
      if (clamped !== page) setPage(clamped);
      else await fetchCoupons(page, PAGE_SIZE);
    } else {
      toast.error(useCouponsStore.getState().error ?? "خطا در حذف کد تخفیف");
    }
  };

  const handleToggleActive = async (id: string, isActive: boolean) => {
    setSubmitting(true);
    const msg = await updateCoupon({ id, isActive: !isActive });
    setSubmitting(false);
    if (msg) {
      toast.success(msg);
    } else {
      toast.error(
        useCouponsStore.getState().error ?? "خطا در به‌روزرسانی کد تخفیف",
      );
    }
  };

  const isEmpty = !pending && coupons.length === 0 && !error;
  const showLoading = pending && coupons.length === 0;

  return (
    <>
      <ConfirmDialog
        isOpen={!!deletingId}
        title="حذف کد تخفیف"
        description="آیا مطمئن هستید که می‌خواهید این کد تخفیف را حذف کنید؟ این عملیات قابل بازگشت نیست."
        confirmText="بله، حذف کن"
        cancelText="لغو"
        pending={submitting}
        onConfirm={() => void handleDeleteConfirm()}
        onCancel={() => setDeletingId(null)}
      />

      <Modal
        isOpen={creating}
        onClose={() => setCreating(false)}
        title="کد تخفیف جدید"
        canClose={!pending}
      >
        <CreateCouponForm
          onClose={() => {
            setCreating(false);
            void fetchCoupons(page, PAGE_SIZE);
          }}
        />
      </Modal>

      <Modal
        isOpen={editing !== null}
        onClose={() => setEditing(null)}
        title="ویرایش کد تخفیف"
        maxWidth="max-w-lg"
      >
        {editing && (
          <CreateCouponForm
            coupon={editing}
            onClose={() => {
              setEditing(null);
              void fetchCoupons(page, PAGE_SIZE);
            }}
          />
        )}
      </Modal>

      <div className="space-y-4">
        <div className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2 min-w-0">
              <Ticket className="w-5 h-5 text-ember-500 dark:text-ember-100 shrink-0" />
              <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100 truncate">
                مدیریت کدهای تخفیف
              </h2>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => void fetchCoupons(page, PAGE_SIZE)}
                disabled={pending}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-white/5 transition motion-reduce:transition-none disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <RefreshCw size={16} />
                به‌روزرسانی
              </button>
              <button
                type="button"
                onClick={() => setCreating(true)}
                disabled={pending}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-ember-500 hover:bg-ember-600 text-white text-sm transition motion-reduce:transition-none disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Plus size={16} />
                جدید
              </button>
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
                onClick={() => void fetchCoupons(page, PAGE_SIZE)}
                className="inline-flex items-center gap-1 self-start sm:self-auto text-sm font-medium text-red-700 dark:text-red-300 hover:underline"
              >
                <RefreshCw size={16} />
                تلاش مجدد
              </button>
            </div>
          )}

          <div className="overflow-x-auto rounded-xl">
            <table className="w-full min-w-[960px] text-sm text-right">
              <thead className="text-xs uppercase text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-white/10">
                <tr>
                  <th className="px-4 py-3">کد</th>
                  <th className="px-4 py-3">نوع</th>
                  <th className="px-4 py-3">مقدار</th>
                  <th className="px-4 py-3">استفاده</th>
                  <th className="px-4 py-3">انقضا</th>
                  <th className="px-4 py-3">پلن‌ها</th>
                  <th className="px-4 py-3">وضعیت</th>
                  <th className="px-4 py-3 text-center">اکشن</th>
                </tr>
              </thead>
              <tbody>
                {showLoading ? (
                  <tr>
                    <td
                      colSpan={COLUMN_COUNT}
                      className="text-center py-6 text-stone-500 dark:text-stone-400"
                    >
                      در حال دریافت...
                    </td>
                  </tr>
                ) : (
                  <>
                    {coupons.map((c) => (
                      <tr
                        key={c.id}
                        className="border-b border-stone-100 dark:border-white/5 hover:bg-stone-50 dark:hover:bg-white/5 transition-colors motion-reduce:transition-none"
                      >
                        <td className="px-4 py-3">
                          <Badge tone="neutral">
                            <span dir="ltr">{c.code}</span>
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-stone-600 dark:text-stone-300">
                          {c.type === "percent" ? "درصدی" : "مبلغی"}
                        </td>
                        <td className="px-4 py-3 text-stone-600 dark:text-stone-300 whitespace-nowrap">
                          {formatNumber(c.value)}
                          {c.type === "percent" ? " ٪" : " تومان"}
                        </td>
                        <td className="px-4 py-3 text-stone-600 dark:text-stone-300 whitespace-nowrap">
                          {formatNumber(c.usedCount)}
                          {" / "}
                          {c.maxUses == null
                            ? "نامحدود"
                            : formatNumber(c.maxUses)}
                        </td>
                        <td className="px-4 py-3 text-stone-600 dark:text-stone-300 text-xs whitespace-nowrap">
                          {c.expiresAt
                            ? new Date(c.expiresAt).toLocaleDateString("fa-IR")
                            : "—"}
                        </td>
                        <td className="px-4 py-3 text-stone-600 dark:text-stone-300 text-xs whitespace-nowrap">
                          {applicablePlansLabel(c.applicablePlans)}
                        </td>
                        <td className="px-4 py-3">
                          <Badge tone={activeTone(c.isActive)}>
                            {c.isActive ? "فعال" : "غیرفعال"}
                          </Badge>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-center gap-2">
                            <button
                              type="button"
                              onClick={() => setEditing(c)}
                              disabled={submitting || pending}
                              className="p-2 rounded-lg hover:bg-ember-500/10 text-ember-600 dark:text-ember-100 transition motion-reduce:transition-none disabled:opacity-40 disabled:cursor-not-allowed"
                              aria-label="ویرایش"
                              title="ویرایش"
                            >
                              <Edit size={18} />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void handleToggleActive(c.id, c.isActive)
                              }
                              disabled={submitting || pending}
                              className="p-2 rounded-lg hover:bg-green-500/10 text-green-600 dark:text-green-400 transition motion-reduce:transition-none disabled:opacity-40 disabled:cursor-not-allowed"
                              aria-label="فعال/غیرفعال"
                              title={
                                c.isActive ? "غیرفعال‌سازی" : "فعال‌سازی"
                              }
                            >
                              <Power size={18} />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeletingId(c.id)}
                              disabled={submitting || pending}
                              className="p-2 rounded-lg hover:bg-red-500/10 text-red-600 dark:text-red-400 transition motion-reduce:transition-none disabled:opacity-40 disabled:cursor-not-allowed"
                              aria-label="حذف"
                              title="حذف"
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
                          colSpan={COLUMN_COUNT}
                          className="text-center py-6 text-stone-500 dark:text-stone-400"
                        >
                          کد تخفیفی یافت نشد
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
