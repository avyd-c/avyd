"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ClipboardList,
  Clock,
  Edit,
  Package,
  Plus,
  Search,
  Trash2,
  Wallet,
} from "lucide-react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  deleteInventoryItem,
  getExpiring,
  getInventoryItems,
  getLowStock,
  getValuation,
} from "@/store/inventory/action";
import { clearCurrent } from "@/store/inventory/inventorySlice";
import { formatNumber } from "@/libs/price";
import { isFeatureAllowed } from "@/store/subscription/format";
import PlanUpgradePrompt from "@/components/subscription/PlanUpgradePrompt";
import { notifySuccess, notifyError } from "@/libs/toast";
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
import { InventoryItemForm } from "@/features/inventory/forms/InventoryItemForm";
import { ValuationSection } from "@/features/inventory/ValuationSection";
import {
  baseUnitLabel,
  formatBaseQuantity,
  stockStatusLabel,
  stockTone,
} from "@/features/inventory/stock";
import { canUseCapability } from "@/features/employee/capabilities";

const PAGE_SIZE = 10;

/**
 * The only categorical server filter `GET /inventory/items` supports is
 * `lowStock` — items carry no category field — so the "category" filter is
 * the stock-status select below (همه / فقط کم‌موجودی), wired to that param.
 */
type StockFilter = "all" | "low";

export default function InventoryListPage() {
  const dispatch = useAppDispatch();
  const {
    items,
    itemsTotal,
    valuation,
    lowStock,
    expiring,
    pending,
    error,
    lastError,
  } = useAppSelector((state) => state.inventory);
  const user = useAppSelector((state) => state.user.user);
  const canWrite = canUseCapability(user, "inventory:write");
  const currentPlan = useAppSelector((state) => state.subscription.current);
  const inventoryAllowed =
    currentPlan === null || isFeatureAllowed(currentPlan.plan.limits, "inventory");

  const [searchTerm, setSearchTerm] = useState("");
  const [debounced, setDebounced] = useState("");
  const [stockFilter, setStockFilter] = useState<StockFilter>("all");
  const [currentPage, setCurrentPage] = useState(1);
  const [showCreate, setShowCreate] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(searchTerm.trim()), 400);
    return () => clearTimeout(t);
  }, [searchTerm]);

  useEffect(() => {
    if (!inventoryAllowed) return;
    dispatch(clearCurrent());
    dispatch(getValuation());
    dispatch(getLowStock());
    dispatch(getExpiring(30));
  }, [dispatch, inventoryAllowed]);

  useEffect(() => {
    if (!inventoryAllowed) return;
    dispatch(
      getInventoryItems({
        search: debounced || undefined,
        lowStock: stockFilter === "low" || undefined,
        includeInactive: true,
        page: currentPage,
        limit: PAGE_SIZE,
      })
    );
  }, [dispatch, debounced, stockFilter, currentPage, inventoryAllowed]);

  useEffect(() => {
    setCurrentPage(1);
  }, [debounced, stockFilter]);

  const totalPages = Math.max(1, Math.ceil(itemsTotal / PAGE_SIZE));

  const lowStockIds = useMemo(
    () => new Set(lowStock.map((i) => i._id)),
    [lowStock]
  );

  /** Tone + label computed once, so the desktop table and phone cards agree. */
  const rows = items.map((item) => {
    const tone = stockTone(item.currentStock, item.minStock);
    const shownTone =
      lowStockIds.has(item._id) || tone !== "neutral" ? tone : "neutral";
    return { item, shownTone };
  });

  const reloadInventory = useCallback(() => {
    dispatch(
      getInventoryItems({
        search: debounced || undefined,
        lowStock: stockFilter === "low" || undefined,
        includeInactive: true,
        page: currentPage,
        limit: PAGE_SIZE,
      })
    );
    dispatch(getValuation());
    dispatch(getLowStock());
    dispatch(getExpiring(30));
  }, [dispatch, debounced, stockFilter, currentPage]);

  // One decision for loading / empty / error / stale (#100): a failed fetch
  // must never render as "آیتمی پیدا نشد", and a failed refresh keeps the
  // rows already on screen with a warning instead of wiping them.
  const listState = classifyLoad({ pending, error, count: items.length });

  const confirmDelete = () => {
    if (!deleteId) return;
    dispatch(deleteInventoryItem(deleteId))
      .unwrap()
      .then((res) => {
        notifySuccess(res.message, "آیتم حذف شد");
        reloadInventory();
      })
      .catch((err) => notifyError(err))
      .finally(() => setDeleteId(null));
  };

  const closeCreateModal = () => {
    setShowCreate(false);
    reloadInventory();
  };

  // The plan gate and the ready view are the same route; one heading literal
  // keeps it at exactly one H1 whichever branch renders.
  const pageTitle = (
    <h1 className="text-lg font-bold text-stone-900 dark:text-stone-100 flex items-center gap-2">
      <Package size={20} className="text-ember-600 dark:text-ember-200" />
      انبارداری
    </h1>
  );

  if (!inventoryAllowed) {
    return (
      <div className="p-4 md:p-8 max-w-5xl mx-auto space-y-6">
        {pageTitle}
        <PlanUpgradePrompt
          title="انبارداری در پلن فعلی شما فعال نیست"
          description="برای استفاده از امکانات انبار، پلن اشتراک خود را ارتقا دهید."
        />
      </div>
    );
  }

  return (
    <>
      <ConfirmDialog
        isOpen={canWrite && !!deleteId}
        title="حذف آیتم انبار"
        description="آیتم به‌صورت نرم حذف می‌شود و تاریخچه تراکنش‌ها حفظ می‌ماند. ادامه می‌دهید؟"
        confirmText="بله، حذف کن"
        cancelText="لغو"
        pending={pending}
        onConfirm={confirmDelete}
        onCancel={() => setDeleteId(null)}
      />
      <Modal
        isOpen={canWrite && showCreate}
        onClose={() => setShowCreate(false)}
        title="آیتم جدید انبار"
        maxWidth="max-w-md"
        mobileSheet
      >
        <InventoryItemForm onClose={closeCreateModal} />
      </Modal>

      <div className="space-y-6">
        {/* Summary cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Card>
            <div className="flex items-center gap-3 mb-2">
              <span className="w-10 h-10 rounded-xl bg-ember-500/10 dark:bg-ember-500/20 text-ember-600 dark:text-ember-200 grid place-items-center shrink-0">
                <Wallet size={20} />
              </span>
              <span className="text-sm text-stone-500 dark:text-stone-400">
                ارزش موجودی
              </span>
            </div>
            <p className="text-2xl font-bold text-stone-900 dark:text-stone-100">
              {formatNumber(valuation?.totalValue)}
              <span className="text-sm font-normal text-stone-500 dark:text-stone-400 mr-1">
                تومان
              </span>
            </p>
          </Card>
          <Card>
            <div className="flex items-center gap-3 mb-2">
              <span className="w-10 h-10 rounded-xl bg-red-500/10 dark:bg-red-500/20 text-red-600 dark:text-red-400 grid place-items-center shrink-0">
                <AlertTriangle size={20} />
              </span>
              <span className="text-sm text-stone-500 dark:text-stone-400">
                کم‌موجودی
              </span>
            </div>
            <p className="text-2xl font-bold text-stone-900 dark:text-stone-100">
              {formatNumber(lowStock.length)}
              <span className="text-sm font-normal text-stone-500 dark:text-stone-400 mr-1">
                آیتم
              </span>
            </p>
          </Card>
          <Card>
            <div className="flex items-center gap-3 mb-2">
              <span className="w-10 h-10 rounded-xl bg-amber-500/10 dark:bg-amber-500/20 text-amber-600 dark:text-amber-400 grid place-items-center shrink-0">
                <Clock size={20} />
              </span>
              <span className="text-sm text-stone-500 dark:text-stone-400">
                نزدیک به انقضا (۳۰ روز)
              </span>
            </div>
            <p className="text-2xl font-bold text-stone-900 dark:text-stone-100">
              {formatNumber(expiring.length)}
              <span className="text-sm font-normal text-stone-500 dark:text-stone-400 mr-1">
                بچ
              </span>
            </p>
          </Card>
        </div>

        <ValuationSection
          valuation={valuation}
          pending={pending}
          error={lastError ?? error}
          onRetry={() => dispatch(getValuation())}
        />

        {/* Table */}
        <Card>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
            {pageTitle}
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href="/dashboard/inventory/counts"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-700 dark:text-stone-300 hover:border-ember-500 transition motion-reduce:transition-none"
              >
                <ClipboardList size={16} />
                شمارش انبار
              </Link>
              <Link
                href="/dashboard/inventory/import"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-700 dark:text-stone-300 hover:border-ember-500 transition motion-reduce:transition-none"
              >
                درون‌ریزی / برون‌بری
              </Link>
              {canWrite && (
                <Button
                  type="button"
                  size="sm"
                  className="gap-2"
                  onClick={() => setShowCreate(true)}
                >
                  <Plus size={18} />
                  آیتم جدید
                </Button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap gap-2 mb-4">
            <select
              value={stockFilter}
              onChange={(e) => setStockFilter(e.target.value as StockFilter)}
              className="w-full sm:w-44 py-2 px-3 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none text-sm text-stone-800 dark:text-stone-100"
              aria-label="فیلتر وضعیت موجودی"
            >
              <option value="all">همه آیتم‌ها</option>
              <option value="low">فقط کم‌موجودی</option>
            </select>
            <div className="relative w-full sm:w-auto sm:flex-1 sm:min-w-52">
              <Search
                size={18}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 dark:text-stone-500"
              />
              <input
                type="text"
                placeholder="جستجو در آیتم‌ها..."
                aria-label="جستجوی موجودی"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-4 pr-10 py-2 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none text-sm text-stone-800 dark:text-stone-100"
              />
            </div>
          </div>

          {/* Desktop table */}
          {listState === "stale" && (
            <div className="mb-4">
              <StaleNotice onRetry={reloadInventory} />
            </div>
          )}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm text-right">
              <thead className="text-xs uppercase text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-white/10">
                <tr>
                  <th className="px-4 py-3">نام</th>
                  <th className="px-4 py-3 text-center">موجودی</th>
                  <th className="px-4 py-3 text-center">وضعیت</th>
                  <th className="px-4 py-3 text-center">فعال</th>
                  <th className="px-4 py-3 text-center">اکشن</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ item, shownTone }) => (
                  <tr
                    key={item._id}
                    className="border-b border-stone-100 dark:border-white/5 hover:bg-stone-50 dark:hover:bg-white/5 transition-colors motion-reduce:transition-none"
                  >
                    <td className="px-4 py-3">
                      <Link
                        href={`/dashboard/inventory/${item._id}`}
                        className="block font-medium text-stone-900 dark:text-stone-100 hover:text-ember-600 dark:hover:text-ember-200 transition motion-reduce:transition-none"
                      >
                        {item.name}
                      </Link>
                      <span className="block text-xs text-stone-500 dark:text-stone-400">
                        واحد: {baseUnitLabel(item.baseUnit)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-center font-semibold text-stone-900 dark:text-stone-100 whitespace-nowrap">
                      {formatBaseQuantity(item.currentStock, item.baseUnit)}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <Badge tone={shownTone}>
                        {stockStatusLabel(shownTone)}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-center text-stone-600 dark:text-stone-300">
                      {item.isActive ? "بله" : "خیر"}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-center gap-1">
                        {canWrite && (
                          <Link
                            href={`/dashboard/inventory/${item._id}`}
                            className="p-2 rounded-lg text-ember-600 dark:text-ember-200 hover:bg-ember-500/10 transition motion-reduce:transition-none"
                            aria-label="مدیریت آیتم"
                            title="مدیریت"
                          >
                            <Edit size={18} />
                          </Link>
                        )}
                        {canWrite && (
                          <button
                            type="button"
                            className="p-2 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-500/10 transition motion-reduce:transition-none cursor-pointer"
                            onClick={() => setDeleteId(item._id)}
                            aria-label="حذف آیتم"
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
                            "دریافت آیتم‌های انبار انجام نشد"
                          )}
                          onRetry={reloadInventory}
                        />
                      ) : (
                        "آیتمی پیدا نشد"
                      )}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Phone cards: one item per row, no horizontal scroll */}
          <div className="md:hidden space-y-2">
            {rows.map(({ item, shownTone }) => (
              <div
                key={item._id}
                className="flex items-start gap-2 rounded-xl border border-stone-200 dark:border-white/10 p-3"
              >
                <Link
                  href={`/dashboard/inventory/${item._id}`}
                  className="min-w-0 flex-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium text-stone-900 dark:text-stone-100">
                      {item.name}
                    </span>
                    <Badge tone={shownTone}>
                      {stockStatusLabel(shownTone)}
                    </Badge>
                  </div>
                  <p className="mt-2 text-lg font-bold text-stone-900 dark:text-stone-100">
                    {formatBaseQuantity(item.currentStock, item.baseUnit)}
                  </p>
                  <p className="text-xs text-stone-500 dark:text-stone-400">
                    موجودی فعلی • {item.isActive ? "فعال" : "غیرفعال"}
                  </p>
                </Link>
                {canWrite && (
                  <button
                    type="button"
                    className="p-2 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-500/10 transition motion-reduce:transition-none cursor-pointer"
                    onClick={() => setDeleteId(item._id)}
                    aria-label={`حذف ${item.name}`}
                    title="حذف"
                  >
                    <Trash2 size={18} />
                  </button>
                )}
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
                      "دریافت آیتم‌های انبار انجام نشد"
                    )}
                    onRetry={reloadInventory}
                  />
                </div>
              ) : (
                <p className="rounded-xl border border-stone-200 dark:border-white/10 p-6 text-center text-sm text-stone-500 dark:text-stone-400">
                  {listState === "loading" ? "در حال دریافت..." : "آیتمی پیدا نشد"}
                </p>
              ))}
          </div>

          <Pagination
            currentPage={currentPage}
            totalPages={totalPages}
            onPageChange={(p) => setCurrentPage(p)}
          />
        </Card>
      </div>
    </>
  );
}
