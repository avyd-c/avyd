"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ClipboardList, Plus } from "lucide-react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { getInventoryCounts } from "@/store/inventoryCount/action";
import {
  INVENTORY_COUNT_STATUS_OPTIONS,
  countProgress,
  inventoryCountListParams,
  inventoryCountStatusLabel,
  inventoryCountStatusTone,
  type InventoryCountStatus,
  type InventoryCountType,
} from "@/features/inventory/counts";
import { formatFaDate, formatStockQty } from "@/features/inventory/stock";
import { isFeatureAllowed } from "@/store/subscription/format";
import PlanUpgradePrompt from "@/components/subscription/PlanUpgradePrompt";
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
import { InventoryCountCreateForm } from "@/features/inventory/forms/InventoryCountCreateForm";
import { canUseCapability } from "@/features/employee/capabilities";

const PAGE_SIZE = 10;

/** Stock counts (#204): list, filter and open one. */
export default function InventoryCountsPage() {
  const dispatch = useAppDispatch();
  const router = useRouter();
  const { items, total, pending, error, lastError } = useAppSelector(
    (state) => state.inventoryCount
  );
  const currentPlan = useAppSelector((state) => state.subscription.current);
  const user = useAppSelector((state) => state.user.user);
  const canWrite = canUseCapability(user, "inventory:write");
  const inventoryAllowed =
    currentPlan === null || isFeatureAllowed(currentPlan.plan.limits, "inventory");

  const [statusFilter, setStatusFilter] = useState<InventoryCountStatus | "">(
    ""
  );
  const [currentPage, setCurrentPage] = useState(1);
  const [showCreate, setShowCreate] = useState(false);

  const loadCounts = useCallback(() => {
    dispatch(
      getInventoryCounts(
        inventoryCountListParams({
          status: statusFilter,
          page: currentPage,
          limit: PAGE_SIZE,
        })
      )
    );
  }, [dispatch, statusFilter, currentPage]);

  useEffect(() => {
    if (!inventoryAllowed) return;
    loadCounts();
  }, [loadCounts, inventoryAllowed]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const listState = classifyLoad({ pending, error, count: items.length });

  const onCreated = (count: InventoryCountType) => {
    setShowCreate(false);
    router.push(`/dashboard/inventory/counts/${count.id}`);
  };

  const pageTitle = (
    <h1 className="text-lg font-bold text-stone-900 dark:text-stone-100 flex items-center gap-2">
      <ClipboardList size={20} className="text-ember-600 dark:text-ember-200" />
      شمارش انبار
    </h1>
  );

  if (!inventoryAllowed) {
    return (
      <div className="p-4 md:p-8 max-w-5xl mx-auto space-y-6">
        {pageTitle}
        <PlanUpgradePrompt
          title="شمارش انبار در پلن فعلی شما فعال نیست"
          description="برای شمارش موجودی انبار، پلن اشتراک خود را ارتقا دهید."
        />
      </div>
    );
  }

  return (
    <>
      <Modal
        isOpen={canWrite && showCreate}
        onClose={() => setShowCreate(false)}
        title="شمارش انبار جدید"
        maxWidth="max-w-2xl"
        mobileSheet
      >
        <InventoryCountCreateForm
          onClose={() => setShowCreate(false)}
          onCreated={onCreated}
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
              onClick={() => setShowCreate(true)}
            >
              <Plus size={18} />
              شمارش جدید
            </Button>
          )}
        </div>

        <div className="flex flex-wrap gap-2 mb-4">
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as InventoryCountStatus | "");
              setCurrentPage(1);
            }}
            aria-label="فیلتر وضعیت شمارش"
            className="w-full sm:w-44 py-2 px-3 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none text-sm text-stone-800 dark:text-stone-100"
          >
            <option value="">همه وضعیت‌ها</option>
            {INVENTORY_COUNT_STATUS_OPTIONS.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </div>

        {listState === "stale" && (
          <div className="mb-4">
            <StaleNotice onRetry={loadCounts} />
          </div>
        )}

        {/* Desktop table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-sm text-right">
            <thead className="text-xs uppercase text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-white/10">
              <tr>
                <th className="px-4 py-3">تاریخ</th>
                <th className="px-4 py-3 text-center">وضعیت</th>
                <th className="px-4 py-3 text-center">ردیف‌ها</th>
                <th className="px-4 py-3 text-center">پیشرفت شمارش</th>
                <th className="px-4 py-3 text-center">اختلاف‌دار</th>
                <th className="px-4 py-3 text-center">اکشن</th>
              </tr>
            </thead>
            <tbody>
              {items.map((count) => (
                <tr
                  key={count.id}
                  className="border-b border-stone-100 dark:border-white/5 hover:bg-stone-50 dark:hover:bg-white/5 transition-colors motion-reduce:transition-none"
                >
                  <td className="px-4 py-3">
                    <Link
                      href={`/dashboard/inventory/counts/${count.id}`}
                      className="font-medium text-stone-900 dark:text-stone-100 hover:text-ember-600 dark:hover:text-ember-200 transition motion-reduce:transition-none"
                    >
                      {formatFaDate(count.createdAt)}
                    </Link>
                    {count.notes && (
                      <span className="block max-w-64 truncate text-xs text-stone-500 dark:text-stone-400">
                        {count.notes}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-center">
                    <Badge tone={inventoryCountStatusTone(count.status)}>
                      {inventoryCountStatusLabel(count.status)}
                    </Badge>
                  </td>
                  <td className="px-4 py-3 text-center text-stone-600 dark:text-stone-300">
                    {formatStockQty(count.lineCount)}
                  </td>
                  <td className="px-4 py-3">
                    <div className="mx-auto w-24">
                      <div className="h-1.5 w-full rounded-full bg-stone-200 dark:bg-white/10">
                        <div
                          className="h-full rounded-full bg-ember-500"
                          style={{ width: `${countProgress(count)}%` }}
                        />
                      </div>
                      <span className="mt-1 block text-center text-xs text-stone-500 dark:text-stone-400">
                        {formatStockQty(countProgress(count))}٪
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-center">
                    {count.varianceLineCount > 0 ? (
                      <Badge tone="warning">
                        {formatStockQty(count.varianceLineCount)}
                      </Badge>
                    ) : (
                      <span className="text-stone-500 dark:text-stone-400">
                        —
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-center">
                    <Link
                      href={`/dashboard/inventory/counts/${count.id}`}
                      className="inline-flex px-3 py-1.5 rounded-lg text-sm text-ember-600 dark:text-ember-200 hover:bg-ember-500/10 transition motion-reduce:transition-none"
                    >
                      {count.status === "draft" ? "ادامه شمارش" : "مشاهده"}
                    </Link>
                  </td>
                </tr>
              ))}
              {items.length === 0 && (
                <tr>
                  <td
                    colSpan={6}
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
                          "دریافت شمارش‌های انبار انجام نشد"
                        )}
                        onRetry={loadCounts}
                      />
                    ) : (
                      "شمارشی پیدا نشد"
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Phone cards */}
        <div className="md:hidden space-y-2">
          {items.map((count) => (
            <Link
              key={count.id}
              href={`/dashboard/inventory/counts/${count.id}`}
              className="block rounded-xl border border-stone-200 dark:border-white/10 p-3 hover:border-ember-500/40 transition motion-reduce:transition-none"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-stone-900 dark:text-stone-100">
                  {formatFaDate(count.createdAt)}
                </span>
                <Badge tone={inventoryCountStatusTone(count.status)}>
                  {inventoryCountStatusLabel(count.status)}
                </Badge>
              </div>
              <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">
                {formatStockQty(count.lineCount)} ردیف •{" "}
                {formatStockQty(countProgress(count))}٪ شمارش‌شده
                {count.varianceLineCount > 0 &&
                  ` • ${formatStockQty(count.varianceLineCount)} اختلاف‌دار`}
              </p>
              {count.notes && (
                <p className="mt-1 truncate text-xs text-stone-500 dark:text-stone-400">
                  {count.notes}
                </p>
              )}
            </Link>
          ))}
          {items.length === 0 &&
            (listState === "error" ? (
              <div className="rounded-xl border border-stone-200 dark:border-white/10 p-3">
                <ErrorState
                  compact
                  error={lastError}
                  message={loadErrorMessage(
                    error,
                    "دریافت شمارش‌های انبار انجام نشد"
                  )}
                  onRetry={loadCounts}
                />
              </div>
            ) : (
              <p className="rounded-xl border border-stone-200 dark:border-white/10 p-6 text-center text-sm text-stone-500 dark:text-stone-400">
                {listState === "loading"
                  ? "در حال دریافت..."
                  : "شمارشی پیدا نشد"}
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
