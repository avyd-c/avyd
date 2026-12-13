"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Contact, Eye, Plus, RefreshCw, Search, Trash2 } from "lucide-react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { deleteCustomer, getCustomers } from "@/store/customer/action";
import {
  CUSTOMER_PAGE_SIZE,
  buildCustomerListQuery,
  customerListView,
  customerPageInfo,
} from "@/features/customer/list";
import { CustomerForm } from "@/features/customer/forms/CustomerForm";
import type { CustomerType } from "@/features/customer/types";
import { formatNumber } from "@/libs/price";
import { notifySuccess, notifyError } from "@/libs/toast";
import ConfirmDialog from "@/components/ConfirmDialog";
import Modal from "@/components/Modal";
import Pagination from "@/components/dashboard/Pagination";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { ErrorState, StaleNotice } from "@/components/ErrorState";

/** Membership date only (no time) in Persian digits. */
const faDate = (iso: string) =>
  !iso
    ? "—"
    : new Date(iso).toLocaleDateString("fa-IR", {
        year: "numeric",
        month: "short",
        day: "numeric",
      });

export default function CustomersPage() {
  const dispatch = useAppDispatch();
  const { items, total, pending, error, lastError } = useAppSelector(
    (state) => state.customer,
  );
  const role = useAppSelector((state) => state.user.user?.role);
  // The backend's create/update/delete routes are @Roles('user','admin');
  // an employee token may read the list but must not be offered a write.
  const canManage = role === "user" || role === "admin";

  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<CustomerType | null>(null);
  // The classifier only knows what the slice knows. Before the first request
  // settles there are no rows and no error, which must read as loading — not
  // as «مشتری‌ای پیدا نشد» (same start-at-loading rule as the debts page).
  const [requested, setRequested] = useState(() => items.length > 0);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebounced(search.trim());
      setPage(1);
    }, 400);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useCallback(() => {
    setRequested(true);
    dispatch(
      getCustomers(
        buildCustomerListQuery({
          search: debounced,
          page,
          limit: CUSTOMER_PAGE_SIZE,
        }),
      ),
    );
  }, [dispatch, debounced, page]);

  useEffect(() => {
    load();
  }, [load]);

  // Page count comes from the server's real total, never items.length.
  const { totalPages, safePage } = customerPageInfo(
    total,
    page,
    CUSTOMER_PAGE_SIZE,
  );
  useEffect(() => {
    if (page !== safePage) setPage(safePage);
  }, [page, safePage]);

  // One decision for loading / empty / error / stale (#100/#124): a failed
  // fetch must never render as «مشتری‌ای پیدا نشد», and a failed refresh keeps
  // the rows already on screen.
  const view = customerListView({
    pending: pending || !requested,
    error,
    count: items.length,
  });

  const confirmDelete = () => {
    if (!deleteTarget) return;
    dispatch(deleteCustomer(deleteTarget._id))
      .unwrap()
      .then((res) => {
        notifySuccess(res.message, "مشتری حذف شد");
        load();
      })
      .catch((err) => notifyError(err, "حذف مشتری انجام نشد"))
      .finally(() => setDeleteTarget(null));
  };

  return (
    <>
      <ConfirmDialog
        isOpen={!!deleteTarget}
        title="حذف مشتری"
        description={`«${deleteTarget?.name ?? ""}» حذف شود؟ حذف نرم است و سفارش‌ها و بدهی‌های قبلی حفظ می‌شوند.`}
        confirmText="بله، حذف کن"
        cancelText="لغو"
        pending={pending}
        onConfirm={confirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
      <Modal
        isOpen={createOpen}
        onClose={() => setCreateOpen(false)}
        title="مشتری جدید"
        maxWidth="max-w-md"
        mobileSheet
      >
        <CustomerForm
          onDone={() => {
            setCreateOpen(false);
            load();
          }}
        />
      </Modal>

      <div className="space-y-6">
        <Card>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
            <div className="min-w-0">
              <h1 className="text-lg font-bold text-stone-900 dark:text-stone-100 flex items-center gap-2">
                <Contact size={20} className="text-ember-600 dark:text-ember-200" />
                مشتریان
              </h1>
              <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
                {formatNumber(total)} مشتری ثبت شده
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={load}
                disabled={pending}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-700 dark:text-stone-300 hover:border-ember-500 transition motion-reduce:transition-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <RefreshCw size={16} className={pending ? "animate-spin" : ""} />
                بروزرسانی
              </button>
              {canManage ? (
                <Button
                  type="button"
                  size="sm"
                  className="gap-2"
                  onClick={() => setCreateOpen(true)}
                >
                  <Plus size={18} />
                  مشتری جدید
                </Button>
              ) : (
                <span className="text-xs text-stone-500 dark:text-stone-400">
                  دسترسی شما فقط مشاهده است
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap gap-2 mb-4">
            <div className="relative w-full sm:w-auto sm:flex-1 sm:min-w-52">
              <Search
                size={18}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 dark:text-stone-500"
              />
              <input
                type="text"
                maxLength={80}
                placeholder="جستجو با نام یا شماره تلفن..."
                aria-label="جستجوی مشتریان"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-4 pr-10 py-2 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none text-sm text-stone-800 dark:text-stone-100"
              />
            </div>
          </div>

          {view.state === "stale" && (
            <div className="mb-4">
              <StaleNotice onRetry={load} />
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-right">
              <thead className="text-xs uppercase text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-white/10">
                <tr>
                  <th className="px-4 py-3">مشتری</th>
                  <th className="px-4 py-3">یادداشت</th>
                  <th className="px-4 py-3 text-center">عضویت</th>
                  <th className="px-4 py-3 text-center">اکشن</th>
                </tr>
              </thead>
              <tbody>
                {items.map((customer) => (
                  <tr
                    key={customer._id}
                    className="border-b border-stone-100 dark:border-white/5 hover:bg-stone-50 dark:hover:bg-white/5 transition-colors motion-reduce:transition-none"
                  >
                    <td className="px-4 py-3 max-w-xs">
                      <Link
                        href={`/dashboard/customers/${customer._id}`}
                        className="block truncate font-medium text-stone-900 dark:text-stone-100 hover:text-ember-600 dark:hover:text-ember-200 transition motion-reduce:transition-none"
                      >
                        {customer.name || "بدون نام"}
                      </Link>
                      <span
                        dir="ltr"
                        className="block text-xs text-stone-500 dark:text-stone-400"
                      >
                        {customer.phone || "—"}
                      </span>
                    </td>
                    <td className="px-4 py-3 max-w-xs">
                      <span className="block truncate text-stone-600 dark:text-stone-300">
                        {customer.notes || "—"}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-center text-xs text-stone-500 dark:text-stone-400 whitespace-nowrap">
                      {faDate(customer.createdAt)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-center gap-1">
                        <Link
                          href={`/dashboard/customers/${customer._id}`}
                          className="p-2 rounded-lg text-ember-600 dark:text-ember-200 hover:bg-ember-500/10 transition motion-reduce:transition-none"
                          aria-label={`مشاهده ${customer.name || customer.phone || "مشتری"}`}
                          title="مشاهده"
                        >
                          <Eye size={18} />
                        </Link>
                        {canManage && (
                          <button
                            type="button"
                            className="p-2 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-500/10 transition motion-reduce:transition-none cursor-pointer"
                            onClick={() => setDeleteTarget(customer)}
                            aria-label={`حذف ${customer.name || customer.phone || "مشتری"}`}
                            title="حذف"
                          >
                            <Trash2 size={18} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}

                {items.length === 0 && (
                  <tr>
                    <td
                      colSpan={4}
                      className="text-center py-6 text-stone-500 dark:text-stone-400"
                    >
                      {view.state === "loading" ? (
                        "در حال دریافت..."
                      ) : view.state === "error" ? (
                        <ErrorState
                          compact
                          error={lastError}
                          message={view.message ?? "دریافت مشتریان انجام نشد"}
                          onRetry={load}
                        />
                      ) : (
                        "مشتری‌ای پیدا نشد"
                      )}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <Pagination
            currentPage={safePage}
            totalPages={totalPages}
            onPageChange={setPage}
          />
        </Card>
      </div>
    </>
  );
}
