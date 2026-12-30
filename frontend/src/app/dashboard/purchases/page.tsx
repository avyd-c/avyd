"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Plus, Search, ShoppingBag } from "lucide-react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  getPurchaseOrders,
} from "@/store/purchaseOrder/action";
import {
  PURCHASE_ORDER_STATUS_OPTIONS,
  poProgress,
  purchaseOrderListParams,
  purchaseOrderStatusLabel,
  purchaseOrderStatusTone,
  type PurchaseOrderStatus,
} from "@/features/inventory/purchases";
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
import { PurchaseOrderCreateForm } from "@/features/inventory/forms/PurchaseOrderCreateForm";
import { canUseCapability } from "@/features/employee/capabilities";
import { formatPrice } from "@/libs/price";

const PAGE_SIZE = 10;

/** Purchase orders (#204): list, filter, create and open one. */
export default function PurchasesPage() {
  const dispatch = useAppDispatch();
  const { items, total, pending, error, lastError } = useAppSelector(
    (state) => state.purchaseOrder
  );
  const currentPlan = useAppSelector((state) => state.subscription.current);
  const user = useAppSelector((state) => state.user.user);
  const canWrite = canUseCapability(user, "inventory:write");
  const inventoryAllowed =
    currentPlan === null || isFeatureAllowed(currentPlan.plan.limits, "inventory");

  const [searchTerm, setSearchTerm] = useState("");
  const [debounced, setDebounced] = useState("");
  const [statusFilter, setStatusFilter] = useState<PurchaseOrderStatus | "">("");
  const [currentPage, setCurrentPage] = useState(1);
  const [showCreate, setShowCreate] = useState(false);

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

  const loadOrders = useCallback(() => {
    dispatch(
      getPurchaseOrders(
        purchaseOrderListParams({
          status: statusFilter,
          search: debounced,
          page: currentPage,
          limit: PAGE_SIZE,
        })
      )
    );
  }, [dispatch, statusFilter, debounced, currentPage]);

  useEffect(() => {
    if (!inventoryAllowed) return;
    loadOrders();
  }, [loadOrders, inventoryAllowed]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const listState = classifyLoad({ pending, error, count: items.length });

  const closeCreate = () => {
    setShowCreate(false);
    loadOrders();
  };

  const pageTitle = (
    <h1 className="text-lg font-bold text-stone-900 dark:text-stone-100 flex items-center gap-2">
      <ShoppingBag size={20} className="text-ember-600 dark:text-ember-200" />
      سفارش‌های خرید
    </h1>
  );

  if (!inventoryAllowed) {
    return (
      <div className="p-4 md:p-8 max-w-5xl mx-auto space-y-6">
        {pageTitle}
        <PlanUpgradePrompt
          title="سفارش خرید در پلن فعلی شما فعال نیست"
          description="برای ثبت سفارش خرید و رسید کالا، پلن اشتراک خود را ارتقا دهید."
        />
      </div>
    );
  }

  return (
    <>
      <Modal
        isOpen={canWrite && showCreate}
        onClose={() => setShowCreate(false)}
        title="سفارش خرید جدید"
        maxWidth="max-w-2xl"
        mobileSheet
      >
        <PurchaseOrderCreateForm onClose={closeCreate} />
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
              سفارش خرید جدید
            </Button>
          )}
        </div>

        <div className="flex flex-wrap gap-2 mb-4">
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as PurchaseOrderStatus | "");
              setCurrentPage(1);
            }}
            aria-label="فیلتر وضعیت سفارش خرید"
            className="w-full sm:w-44 py-2 px-3 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none text-sm text-stone-800 dark:text-stone-100"
          >
            <option value="">همه وضعیت‌ها</option>
            {PURCHASE_ORDER_STATUS_OPTIONS.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
          <div className="relative w-full sm:w-auto sm:flex-1 sm:min-w-52">
            <Search
              size={18}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 dark:text-stone-500"
            />
            <input
              type="text"
              placeholder="جستجو در نام تأمین‌کننده..."
              aria-label="جستجوی سفارش خرید"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-4 pr-10 py-2 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none text-sm text-stone-800 dark:text-stone-100"
            />
          </div>
        </div>

        {listState === "stale" && (
          <div className="mb-4">
            <StaleNotice onRetry={loadOrders} />
          </div>
        )}

        {/* Desktop table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-sm text-right">
            <thead className="text-xs uppercase text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-white/10">
              <tr>
                <th className="px-4 py-3">تأمین‌کننده</th>
                <th className="px-4 py-3 text-center">وضعیت</th>
                <th className="px-4 py-3 text-center">پیشرفت</th>
                <th className="px-4 py-3 text-center">مبلغ کل</th>
                <th className="px-4 py-3 text-center">تاریخ</th>
                <th className="px-4 py-3 text-center">اکشن</th>
              </tr>
            </thead>
            <tbody>
              {items.map((order) => (
                <tr
                  key={order.id}
                  className="border-b border-stone-100 dark:border-white/5 hover:bg-stone-50 dark:hover:bg-white/5 transition-colors motion-reduce:transition-none"
                >
                  <td className="px-4 py-3">
                    <Link
                      href={`/dashboard/purchases/${order.id}`}
                      className="font-medium text-stone-900 dark:text-stone-100 hover:text-ember-600 dark:hover:text-ember-200 transition motion-reduce:transition-none"
                    >
                      {order.supplierName}
                    </Link>
                    <span className="block text-xs text-stone-500 dark:text-stone-400">
                      {formatStockQty(order.itemCount)} ردیف
                    </span>
                  </td>
                  <td className="px-4 py-3 text-center">
                    <Badge tone={purchaseOrderStatusTone(order.status)}>
                      {purchaseOrderStatusLabel(order.status)}
                    </Badge>
                  </td>
                  <td className="px-4 py-3">
                    <div className="mx-auto w-24">
                      <div className="h-1.5 w-full rounded-full bg-stone-200 dark:bg-white/10">
                        <div
                          className="h-full rounded-full bg-ember-500"
                          style={{ width: `${poProgress(order)}%` }}
                        />
                      </div>
                      <span className="mt-1 block text-center text-xs text-stone-500 dark:text-stone-400">
                        {formatStockQty(poProgress(order))}٪
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-center text-stone-900 dark:text-stone-100 whitespace-nowrap">
                    {formatPrice(order.totalAmount)}
                  </td>
                  <td className="px-4 py-3 text-center text-stone-600 dark:text-stone-300 whitespace-nowrap">
                    {formatFaDate(order.createdAt)}
                  </td>
                  <td className="px-4 py-3 text-center">
                    <Link
                      href={`/dashboard/purchases/${order.id}`}
                      className="inline-flex px-3 py-1.5 rounded-lg text-sm text-ember-600 dark:text-ember-200 hover:bg-ember-500/10 transition motion-reduce:transition-none"
                    >
                      مشاهده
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
                          "دریافت سفارش‌های خرید انجام نشد"
                        )}
                        onRetry={loadOrders}
                      />
                    ) : (
                      "سفارش خریدی پیدا نشد"
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Phone cards */}
        <div className="md:hidden space-y-2">
          {items.map((order) => (
            <Link
              key={order.id}
              href={`/dashboard/purchases/${order.id}`}
              className="block rounded-xl border border-stone-200 dark:border-white/10 p-3 hover:border-ember-500/40 transition motion-reduce:transition-none"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-medium text-stone-900 dark:text-stone-100">
                  {order.supplierName}
                </span>
                <Badge tone={purchaseOrderStatusTone(order.status)}>
                  {purchaseOrderStatusLabel(order.status)}
                </Badge>
              </div>
              <p className="mt-2 text-lg font-bold text-stone-900 dark:text-stone-100">
                {formatPrice(order.totalAmount)}
              </p>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                {formatStockQty(order.itemCount)} ردیف •{" "}
                {formatFaDate(order.createdAt)} •{" "}
                {formatStockQty(poProgress(order))}٪ دریافت
              </p>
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
                    "دریافت سفارش‌های خرید انجام نشد"
                  )}
                  onRetry={loadOrders}
                />
              </div>
            ) : (
              <p className="rounded-xl border border-stone-200 dark:border-white/10 p-6 text-center text-sm text-stone-500 dark:text-stone-400">
                {listState === "loading"
                  ? "در حال دریافت..."
                  : "سفارش خریدی پیدا نشد"}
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
