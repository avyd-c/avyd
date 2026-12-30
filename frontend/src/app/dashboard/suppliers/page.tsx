"use client";

import { useCallback, useEffect, useState } from "react";
import { Building2, Edit, Plus, Search, Trash2 } from "lucide-react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  deleteSupplier,
  getSuppliers,
} from "@/store/supplier/action";
import {
  supplierContact,
  supplierListParams,
  supplierStatusLabel,
  supplierTone,
  type SupplierType,
} from "@/features/inventory/suppliers";
import { isFeatureAllowed } from "@/store/subscription/format";
import PlanUpgradePrompt from "@/components/subscription/PlanUpgradePrompt";
import { notifyError, notifySuccess } from "@/libs/toast";
import ConfirmDialog from "@/components/ConfirmDialog";
import Modal from "@/components/Modal";
import Pagination from "@/components/dashboard/Pagination";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { ErrorState, StaleNotice } from "@/components/ErrorState";
import {
  classifyLoad,
  loadErrorMessage,
} from "@/features/dashboard/load-state";
import { SupplierForm } from "@/features/inventory/forms/SupplierForm";
import { canUseCapability } from "@/features/employee/capabilities";

const PAGE_SIZE = 10;

type ActiveFilter = "all" | "active" | "inactive";

/** Supplier directory (#204): list, search, create, edit and delete. */
export default function SuppliersPage() {
  const dispatch = useAppDispatch();
  const { items, total, pending, error, lastError } = useAppSelector(
    (state) => state.supplier
  );
  const currentPlan = useAppSelector((state) => state.subscription.current);
  const user = useAppSelector((state) => state.user.user);
  const canWrite = canUseCapability(user, "inventory:write");
  const inventoryAllowed =
    currentPlan === null || isFeatureAllowed(currentPlan.plan.limits, "inventory");

  const [searchTerm, setSearchTerm] = useState("");
  const [debounced, setDebounced] = useState("");
  const [activeFilter, setActiveFilter] = useState<ActiveFilter>("all");
  const [currentPage, setCurrentPage] = useState(1);
  const [formTarget, setFormTarget] = useState<SupplierType | "new" | null>(
    null
  );
  const [deleteTarget, setDeleteTarget] = useState<SupplierType | null>(null);

  // A filter change sets the page in the same event as the filter, so the
  // list effect runs once with both new values (a reset effect would first
  // fire a request with the new filter on the old page).
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebounced(searchTerm.trim());
      setCurrentPage(1);
    }, 400);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  const loadSuppliers = useCallback(() => {
    dispatch(
      getSuppliers(
        supplierListParams({
          search: debounced,
          isActive:
            activeFilter === "all" ? undefined : activeFilter === "active",
          page: currentPage,
          limit: PAGE_SIZE,
        })
      )
    );
  }, [dispatch, debounced, activeFilter, currentPage]);

  useEffect(() => {
    if (!inventoryAllowed) return;
    loadSuppliers();
  }, [loadSuppliers, inventoryAllowed]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const listState = classifyLoad({ pending, error, count: items.length });

  const confirmDelete = () => {
    if (!deleteTarget) return;
    dispatch(deleteSupplier(deleteTarget.id))
      .unwrap()
      .then((res) => {
        notifySuccess(res.message, "تأمین‌کننده حذف شد");
        loadSuppliers();
      })
      .catch((err) => notifyError(err))
      .finally(() => setDeleteTarget(null));
  };

  const closeForm = () => {
    setFormTarget(null);
    loadSuppliers();
  };

  const pageTitle = (
    <h1 className="text-lg font-bold text-stone-900 dark:text-stone-100 flex items-center gap-2">
      <Building2 size={20} className="text-ember-600 dark:text-ember-200" />
      تأمین‌کنندگان
    </h1>
  );

  if (!inventoryAllowed) {
    return (
      <div className="p-4 md:p-8 max-w-5xl mx-auto space-y-6">
        {pageTitle}
        <PlanUpgradePrompt
          title="مدیریت تأمین‌کنندگان در پلن فعلی شما فعال نیست"
          description="برای ثبت تأمین‌کنندگان و سفارش‌های خرید، پلن اشتراک خود را ارتقا دهید."
        />
      </div>
    );
  }

  return (
    <>
      <ConfirmDialog
        isOpen={canWrite && !!deleteTarget}
        title="حذف تأمین‌کننده"
        description={`«${deleteTarget?.name ?? ""}» حذف می‌شود. سفارش‌های خرید ثبت‌شده با نام این تأمین‌کننده باقی می‌مانند. ادامه می‌دهید؟`}
        confirmText="بله، حذف کن"
        cancelText="لغو"
        pending={pending}
        onConfirm={confirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
      <Modal
        isOpen={canWrite && formTarget !== null}
        onClose={() => setFormTarget(null)}
        title={formTarget === "new" ? "تأمین‌کننده جدید" : "ویرایش تأمین‌کننده"}
        maxWidth="max-w-lg"
        mobileSheet
      >
        <SupplierForm
          supplier={
            formTarget === "new" || formTarget === null ? null : formTarget
          }
          onClose={closeForm}
        />
      </Modal>

      <Card>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
          {pageTitle}
          {canWrite && (
            <Button
              type="button"
              size="sm"
              className="gap-2"
              onClick={() => setFormTarget("new")}
            >
              <Plus size={18} />
              تأمین‌کننده جدید
            </Button>
          )}
        </div>

        <div className="flex flex-wrap gap-2 mb-4">
          <select
            value={activeFilter}
            onChange={(e) => {
              setActiveFilter(e.target.value as ActiveFilter);
              setCurrentPage(1);
            }}
            aria-label="فیلتر وضعیت تأمین‌کننده"
            className="w-full sm:w-44 py-2 px-3 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none text-sm text-stone-800 dark:text-stone-100"
          >
            <option value="all">همه تأمین‌کنندگان</option>
            <option value="active">فقط فعال‌ها</option>
            <option value="inactive">فقط غیرفعال‌ها</option>
          </select>
          <div className="relative w-full sm:w-auto sm:flex-1 sm:min-w-52">
            <Search
              size={18}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 dark:text-stone-500"
            />
            <input
              type="text"
              placeholder="جستجو در نام یا شماره..."
              aria-label="جستجوی تأمین‌کننده"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-4 pr-10 py-2 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none text-sm text-stone-800 dark:text-stone-100"
            />
          </div>
        </div>

        {listState === "stale" && (
          <div className="mb-4">
            <StaleNotice onRetry={loadSuppliers} />
          </div>
        )}

        {/* Desktop table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-sm text-right">
            <thead className="text-xs uppercase text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-white/10">
              <tr>
                <th className="px-4 py-3">نام</th>
                <th className="px-4 py-3">تماس</th>
                <th className="px-4 py-3">آدرس</th>
                <th className="px-4 py-3 text-center">وضعیت</th>
                <th className="px-4 py-3 text-center">اکشن</th>
              </tr>
            </thead>
            <tbody>
              {items.map((supplier) => (
                <tr
                  key={supplier.id}
                  className="border-b border-stone-100 dark:border-white/5 hover:bg-stone-50 dark:hover:bg-white/5 transition-colors motion-reduce:transition-none"
                >
                  <td className="px-4 py-3 font-medium text-stone-900 dark:text-stone-100">
                    {supplier.name}
                  </td>
                  <td
                    dir="ltr"
                    className="px-4 py-3 text-right text-stone-600 dark:text-stone-300"
                  >
                    {supplierContact(supplier)}
                  </td>
                  <td className="px-4 py-3 text-stone-600 dark:text-stone-300 max-w-64 truncate">
                    {supplier.address || "—"}
                  </td>
                  <td className="px-4 py-3 text-center">
                    <Badge tone={supplierTone(supplier.isActive)}>
                      {supplierStatusLabel(supplier.isActive)}
                    </Badge>
                  </td>
                  <td className="px-4 py-3">
                    {canWrite && (
                      <div className="flex justify-center gap-1">
                        <button
                          type="button"
                          className="p-2 rounded-lg text-ember-600 dark:text-ember-200 hover:bg-ember-500/10 transition motion-reduce:transition-none cursor-pointer"
                          onClick={() => setFormTarget(supplier)}
                          aria-label={`ویرایش ${supplier.name}`}
                          title="ویرایش"
                        >
                          <Edit size={18} />
                        </button>
                        <button
                          type="button"
                          className="p-2 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-500/10 transition motion-reduce:transition-none cursor-pointer"
                          onClick={() => setDeleteTarget(supplier)}
                          aria-label={`حذف ${supplier.name}`}
                          title="حذف"
                        >
                          <Trash2 size={18} />
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
              {items.length === 0 && (
                <tr>
                  <td
                    colSpan={5}
                    className="text-center py-6 text-stone-500 dark:text-stone-400"
                  >
                    {listState === "loading" ? (
                      "در حال دریافت..."
                    ) : listState === "error" ? (
                      <ErrorState
                        compact
                        error={lastError}
                        message={loadErrorMessage(
                          error,
                          "دریافت تأمین‌کنندگان انجام نشد"
                        )}
                        onRetry={loadSuppliers}
                      />
                    ) : (
                      "تأمین‌کننده‌ای پیدا نشد"
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Phone cards */}
        <div className="md:hidden space-y-2">
          {items.map((supplier) => (
            <div
              key={supplier.id}
              className="rounded-xl border border-stone-200 dark:border-white/10 p-3"
            >
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium text-stone-900 dark:text-stone-100">
                      {supplier.name}
                    </span>
                    <Badge tone={supplierTone(supplier.isActive)}>
                      {supplierStatusLabel(supplier.isActive)}
                    </Badge>
                  </div>
                  <p
                    dir="ltr"
                    className="mt-1 text-right text-xs text-stone-500 dark:text-stone-400"
                  >
                    {supplierContact(supplier)}
                  </p>
                  {supplier.address && (
                    <p className="mt-1 truncate text-xs text-stone-500 dark:text-stone-400">
                      {supplier.address}
                    </p>
                  )}
                </div>
                {canWrite && (
                  <div className="flex shrink-0 gap-1">
                    <button
                      type="button"
                      className="p-2 rounded-lg text-ember-600 dark:text-ember-200 hover:bg-ember-500/10 transition motion-reduce:transition-none cursor-pointer"
                      onClick={() => setFormTarget(supplier)}
                      aria-label={`ویرایش ${supplier.name}`}
                      title="ویرایش"
                    >
                      <Edit size={18} />
                    </button>
                    <button
                      type="button"
                      className="p-2 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-500/10 transition motion-reduce:transition-none cursor-pointer"
                      onClick={() => setDeleteTarget(supplier)}
                      aria-label={`حذف ${supplier.name}`}
                      title="حذف"
                    >
                      <Trash2 size={18} />
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}
          {items.length === 0 &&
            (listState === "error" ? (
              <div className="rounded-xl border border-stone-200 dark:border-white/10 p-3">
                <ErrorState
                  compact
                  error={lastError}
                  message={loadErrorMessage(
                    error,
                    "دریافت تأمین‌کنندگان انجام نشد"
                  )}
                  onRetry={loadSuppliers}
                />
              </div>
            ) : (
              <p className="rounded-xl border border-stone-200 dark:border-white/10 p-6 text-center text-sm text-stone-500 dark:text-stone-400">
                {listState === "loading"
                  ? "در حال دریافت..."
                  : "تأمین‌کننده‌ای پیدا نشد"}
              </p>
            ))}
        </div>

        <Pagination
          currentPage={currentPage}
          totalPages={totalPages}
          onPageChange={(page) => setCurrentPage(page)}
        />
      </Card>
    </>
  );
}
