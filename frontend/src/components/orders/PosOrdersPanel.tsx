"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Eye, Loader2, RefreshCw, Search } from "lucide-react";
import Pagination from "@/components/dashboard/Pagination";
import OrderDetailModal from "@/components/orders/OrderDetailModal";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { ErrorState, StaleNotice } from "@/components/ErrorState";
import {
  classifyLoad,
  loadErrorMessage,
} from "@/features/dashboard/load-state";
import { orderStatusToTone, paginate } from "@/features/order/board";
import {
  formatFaDateTime,
  ORDER_STATUSES,
  orderStatusLabel,
  orderTypeLabel,
} from "@/features/order/constants";
import {
  completionSteps,
  ownerAdvanceLabel,
  ownerFlowSteps,
} from "@/features/order/flow";
import { newIdempotencyKey } from "@/features/order/offline-queue";
import {
  classifyTenderError,
  orderErrorInput,
  resolveFullTenderMethod,
  stableSubmitKey,
  TENDER_ERROR_MESSAGES,
  type SubmitKey,
} from "@/features/order/payment";
import { useOrdersLive } from "@/features/order/use-orders-live";
import {
  changeOrderStatus,
  getOrder,
  getOrders,
  getOrdersSummary,
  registerTender,
  type ChangeOrderStatusBody,
} from "@/store/order/action";
import type { OrderType } from "@/store/order/orderSlice";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { formatNumber, formatPrice } from "@/libs/price";
import { notifyError, notifySuccess } from "@/libs/toast";
import { canUseCapability } from "@/features/employee/capabilities";

const PAGE_SIZE = 10;

const STATUS_FILTERS: { value: string; label: string }[] = [
  { value: "", label: "همه وضعیت‌ها" },
  ...ORDER_STATUSES.map((status) => ({
    value: status,
    label: orderStatusLabel(status),
  })),
];

const TYPE_FILTERS: { value: string; label: string }[] = [
  { value: "", label: "همه انواع" },
  { value: "dine_in", label: "حضوری" },
  { value: "takeaway", label: "بیرون‌بر" },
  { value: "delivery", label: "ارسال" },
];

interface PosOrdersPanelProps {
  /** Bumped by the POS after a create/replay so the panel reloads list + summary. */
  refreshToken?: number;
}

/**
 * Order management embedded under the POS grid so the cashier/owner can
 * advance, inspect and filter orders without leaving the order-taking screen.
 * The full history stays one link away on `/dashboard/orders`.
 */
export default function PosOrdersPanel({
  refreshToken = 0,
}: PosOrdersPanelProps) {
  const dispatch = useAppDispatch();
  const { orders, ordersTotal, summary } = useAppSelector((state) => state.order);
  const user = useAppSelector((state) => state.user.user);
  const canReadOrders = canUseCapability(user, "orders:read");
  const canWriteOrders = canUseCapability(user, "orders:write");

  const [status, setStatus] = useState("");
  const [type, setType] = useState("");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [fetching, setFetching] = useState(true);
  // Local load error: the shared slice `error` flips on every order thunk,
  // including the POS create and the detail modal, and must not drive the panel.
  const [loadError, setLoadError] = useState<unknown>(undefined);
  const [advancingId, setAdvancingId] = useState<string | null>(null);
  const [settlingId, setSettlingId] = useState<string | null>(null);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);

  const requestSeqRef = useRef(0);
  // One replay key per order's one-click tender: a retry after a lost
  // response replays the same attempt instead of writing a second tender.
  const settleSubmitKeysRef = useRef<Map<string, SubmitKey>>(new Map());

  useEffect(() => {
    if (search === debouncedSearch) return;
    const timer = setTimeout(() => {
      setFetching(true);
      setLoadError(undefined);
      setDebouncedSearch(search);
    }, 400);
    return () => clearTimeout(timer);
  }, [search, debouncedSearch]);

  const load = useCallback(() => {
    if (!canReadOrders) return;
    const requestId = ++requestSeqRef.current;
    dispatch(
      getOrders({
        status: status || undefined,
        type: type || undefined,
        search: debouncedSearch || undefined,
        page,
        limit: PAGE_SIZE,
      })
    )
      .unwrap()
      .then((res) => {
        if (requestSeqRef.current !== requestId) return;
        setLoadError(undefined);
        // The server's total shrank past the current page (e.g. a filter
        // change or a refreshed list): park on the clamped page honestly.
        const total = (res as { meta?: { total?: number } })?.meta?.total;
        if (typeof total === "number") {
          const { safePage: nextSafePage } = paginate(total, page, PAGE_SIZE);
          if (nextSafePage !== page) setPage(nextSafePage);
        }
      })
      .catch((err) => {
        if (requestSeqRef.current === requestId) setLoadError(err);
      })
      .finally(() => {
        if (requestSeqRef.current === requestId) setFetching(false);
      });
  }, [dispatch, status, type, debouncedSearch, page, canReadOrders]);

  const refresh = useCallback(() => {
    if (!canReadOrders) return;
    setFetching(true);
    setLoadError(undefined);
    load();
    dispatch(getOrdersSummary());
  }, [dispatch, load, canReadOrders]);

  useEffect(() => {
    if (!canReadOrders) return;
    load();
  }, [load, canReadOrders]);

  useEffect(() => {
    if (!canReadOrders) return;
    dispatch(getOrdersSummary());
  }, [dispatch, canReadOrders]);

  // POS creates and offline replays bump the token; refresh both the list and
  // the counters so the panel never shows the pre-create state.
  const lastRefreshTokenRef = useRef(refreshToken);
  useEffect(() => {
    if (!canReadOrders) return;
    if (lastRefreshTokenRef.current === refreshToken) return;
    lastRefreshTokenRef.current = refreshToken;
    load();
    dispatch(getOrdersSummary());
  }, [refreshToken, load, dispatch, canReadOrders]);

  useOrdersLive({ onRefetch: refresh, enabled: canReadOrders });

  const { totalPages, safePage } = paginate(ordersTotal, page, PAGE_SIZE);

  const loadState = classifyLoad({
    pending: fetching,
    error: loadError,
    count: orders.length,
  });

  const advanceOrder = async (order: OrderType) => {
    if (!canWriteOrders || advancingId !== null) return;
    const steps = ownerFlowSteps(order.status);
    if (steps.length === 0) return;
    setAdvancingId(order.id);
    let completed = 0;
    let lastResponse: unknown;
    try {
      for (const step of steps) {
        const body: ChangeOrderStatusBody = { orderId: order.id, to: step };
        try {
          lastResponse = await dispatch(changeOrderStatus(body)).unwrap();
        } catch (err) {
          notifyError(err, "تغییر وضعیت انجام نشد");
          // Earlier steps already landed on the server; reload the honest
          // state instead of leaving the row at the pre-click status.
          if (completed > 0) refresh();
          return;
        }
        completed += 1;
      }
      notifySuccess(
        (lastResponse as { message?: string })?.message,
        "وضعیت سفارش به‌روزرسانی شد"
      );
      refresh();
    } finally {
      setAdvancingId(null);
    }
  };

  /**
   * One-click settle from the list: re-read the order first (the row may be
   * stale), tender the full fresh remaining when there is one, and — for
   * `payComplete` — walk the whole server-valid completion chain. A tender
   * failure never proceeds to status steps; a status failure after the money
   * landed says so honestly and refreshes instead of claiming success.
   */
  const settleOrder = async (
    order: OrderType,
    mode: "pay" | "payComplete"
  ) => {
    if (!canWriteOrders || settlingId !== null || advancingId !== null) return;
    setSettlingId(order.id);
    let tenderLanded = false;
    try {
      let freshStatus = order.status;
      let freshRemaining: number | undefined = order.remaining;
      let freshPaymentMethod = order.paymentMethod;
      try {
        const res = await dispatch(getOrder(order.id)).unwrap();
        const data = (res as { data?: OrderType })?.data;
        if (data) {
          if (typeof data.status === "string" && data.status.trim()) {
            freshStatus = data.status;
          }
          if (typeof data.remaining === "number") {
            freshRemaining = data.remaining;
          } else if (typeof data.isPaid === "boolean") {
            freshRemaining = data.isPaid ? 0 : freshRemaining;
          }
          if (typeof data.paymentMethod === "string" && data.paymentMethod) {
            freshPaymentMethod = data.paymentMethod;
          }
        }
      } catch (err) {
        notifyError(err, "دریافت سفارش انجام نشد");
        return;
      }

      if (freshStatus === "cancelled") {
        notifyError(undefined, TENDER_ERROR_MESSAGES.cancelled);
        refresh();
        return;
      }

      const amount =
        typeof freshRemaining === "number" && freshRemaining > 0
          ? freshRemaining
          : 0;
      if (amount > 0) {
        const method = resolveFullTenderMethod(
          freshPaymentMethod ?? order.paymentMethod
        );
        const fingerprint = `${order.id}|${method}|${amount}`;
        const nextKey = stableSubmitKey(
          settleSubmitKeysRef.current.get(order.id) ?? null,
          fingerprint,
          newIdempotencyKey
        );
        settleSubmitKeysRef.current.set(order.id, nextKey);
        try {
          await dispatch(
            registerTender({
              orderId: order.id,
              method,
              amount,
              idempotencyKey: nextKey.key,
            })
          ).unwrap();
          settleSubmitKeysRef.current.delete(order.id);
          tenderLanded = true;
        } catch (err) {
          const kind = classifyTenderError(orderErrorInput(err));
          notifyError(err, TENDER_ERROR_MESSAGES[kind]);
          return;
        }
      }

      if (mode === "payComplete") {
        const steps = completionSteps(freshStatus);
        for (const step of steps) {
          try {
            await dispatch(
              changeOrderStatus({ orderId: order.id, to: step })
            ).unwrap();
          } catch (err) {
            notifyError(
              err,
              tenderLanded
                ? "پرداخت ثبت شد اما تکمیل سفارش انجام نشد؛ دوباره تلاش کنید"
                : "تغییر وضعیت انجام نشد"
            );
            refresh();
            return;
          }
        }
        if (!tenderLanded && steps.length === 0) {
          notifySuccess("این سفارش کاملاً پرداخت شده است.");
          refresh();
          return;
        }
        notifySuccess("پرداخت و تکمیل سفارش انجام شد");
        refresh();
        return;
      }

      if (!tenderLanded) {
        notifySuccess("این سفارش کاملاً پرداخت شده است.");
        refresh();
        return;
      }
      notifySuccess("پرداخت کامل ثبت شد");
      refresh();
    } finally {
      setSettlingId(null);
    }
  };

  const busy = advancingId !== null || settlingId !== null;

  // Reading the order list is `orders:read`, while the POS page itself is
  // `orders:write`: an employee with only write must not see this panel fire a
  // list request the backend refuses.
  if (!canReadOrders) return null;

  return (
    <>
      <OrderDetailModal
        orderId={selectedOrderId}
        onClose={() => setSelectedOrderId(null)}
        onChanged={refresh}
      />

      <Card className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100">
              مدیریت سفارش‌ها
            </h2>
            <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">
              امروز: {summary ? formatNumber(summary.today) : "—"} سفارش · در
              جریان: {summary ? formatNumber(summary.active) : "—"}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={refresh}
              disabled={fetching}
            >
              <RefreshCw
                size={14}
                aria-hidden="true"
                className={
                  fetching ? "animate-spin motion-reduce:animate-none" : ""
                }
              />
              <span className="ms-1">بروزرسانی</span>
            </Button>
            <Link
              href="/dashboard/orders"
              className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 px-3 py-1.5 text-xs font-medium text-stone-700 dark:text-stone-200 hover:border-ember-500 transition-all motion-reduce:transition-none active:scale-[0.98] motion-reduce:active:scale-100 focus:outline-none focus:ring-2 focus:ring-ember-500/50 cursor-pointer"
            >
              تاریخچه کامل سفارش‌ها
              <ArrowLeft size={14} aria-hidden="true" />
            </Link>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <select
            value={status}
            onChange={(e) => {
              setFetching(true);
              setLoadError(undefined);
              setStatus(e.target.value);
              setPage(1);
            }}
            aria-label="فیلتر وضعیت"
            className="w-full sm:w-40 py-2 px-3 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none text-sm text-stone-800 dark:text-stone-100"
          >
            {STATUS_FILTERS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <select
            value={type}
            onChange={(e) => {
              setFetching(true);
              setLoadError(undefined);
              setType(e.target.value);
              setPage(1);
            }}
            aria-label="فیلتر نوع سفارش"
            className="w-full sm:w-36 py-2 px-3 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none text-sm text-stone-800 dark:text-stone-100"
          >
            {TYPE_FILTERS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <div className="relative w-full sm:flex-1 sm:min-w-48">
            <Search
              size={18}
              aria-hidden="true"
              className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 dark:text-stone-500"
            />
            <input
              type="text"
              placeholder="جستجو با شماره سفارش، نام، تلفن یا میز..."
              aria-label="جستجوی سفارش‌ها"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              className="w-full pl-4 pr-10 py-2 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none text-sm text-stone-800 dark:text-stone-100"
            />
          </div>
        </div>

        {loadState === "stale" && (
          <StaleNotice
            message="بروزرسانی سفارش‌ها انجام نشد؛ اطلاعات قبلی نمایش داده می‌شود."
            onRetry={refresh}
          />
        )}

        {loadState === "error" ? (
          <ErrorState
            compact
            error={loadError}
            message={loadErrorMessage(loadError, "دریافت سفارش‌ها انجام نشد")}
            onRetry={refresh}
          />
        ) : loadState === "loading" ? (
          <p className="py-6 text-center text-sm text-stone-500 dark:text-stone-400">
            در حال دریافت...
          </p>
        ) : loadState === "empty" ? (
          <p className="py-6 text-center text-sm text-stone-500 dark:text-stone-400">
            سفارشی پیدا نشد
          </p>
        ) : (
          <ul className="space-y-2">
            {orders.map((order) => {
              const advanceLabel = ownerAdvanceLabel(order.status);
              const advanceSteps = ownerFlowSteps(order.status);
              const isAdvancing = advancingId === order.id;
              const isSettling = settlingId === order.id;
              // Paid when either real signal says so: `isPaid === true` wins
              // over a stale positive `remaining`, and `remaining === 0` is
              // paid even if `isPaid` lags. Legacy rows missing both fields
              // stay payable here; the click re-reads the order and skips the
              // tender when it is already paid.
              const rowIsPaid =
                order.isPaid === true ||
                (typeof order.remaining === "number" &&
                  order.remaining === 0);
              const rowHasRemaining = !rowIsPaid;
              let settleLabel: string | null = null;
              let settleMode: "pay" | "payComplete" | null = null;
              if (canWriteOrders && order.status !== "cancelled") {
                if (order.status === "completed") {
                  if (rowHasRemaining) {
                    settleLabel = "پرداخت کامل";
                    settleMode = "pay";
                  }
                } else {
                  settleLabel = rowHasRemaining
                    ? "پرداخت و تکمیل"
                    : "تکمیل سفارش";
                  settleMode = "payComplete";
                }
              }
              return (
                <li
                  key={order.id}
                  className="flex flex-col gap-3 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 p-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        dir="ltr"
                        className="font-bold text-stone-900 dark:text-stone-100"
                      >
                        {order.orderNumber}
                      </span>
                      <Badge tone={orderStatusToTone(order.status)}>
                        {orderStatusLabel(order.status)}
                      </Badge>
                      <span className="text-sm font-semibold text-stone-900 dark:text-stone-100 whitespace-nowrap">
                        {formatPrice(order.total)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-stone-500 dark:text-stone-400">
                      <span className="min-w-0 truncate text-stone-600 dark:text-stone-300">
                        {order.customerName?.trim() || "—"}
                      </span>
                      {order.customerPhone && (
                        <span dir="ltr">{order.customerPhone}</span>
                      )}
                      <span>
                        {orderTypeLabel(order.type)}
                        {order.table ? ` · میز ${order.table}` : ""}
                      </span>
                      <span className="whitespace-nowrap">
                        {formatFaDateTime(order.createdAt)}
                      </span>
                      {typeof order.remaining === "number" &&
                        order.remaining > 0 &&
                        rowHasRemaining && (
                          <span className="whitespace-nowrap text-xs text-amber-700 dark:text-amber-300">
                            مانده: {formatPrice(order.remaining)}
                          </span>
                        )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {settleLabel && settleMode && (
                      <Button
                        type="button"
                        size="sm"
                        className="min-h-9"
                        disabled={busy}
                        onClick={() => {
                          if (settleMode) void settleOrder(order, settleMode);
                        }}
                      >
                        {isSettling && (
                          <Loader2
                            size={14}
                            aria-hidden="true"
                            className="ms-1 animate-spin motion-reduce:animate-none"
                          />
                        )}
                        {isSettling ? "در حال ثبت..." : settleLabel}
                      </Button>
                    )}
                    {canWriteOrders &&
                      advanceLabel &&
                      advanceSteps.length > 0 && (
                      <Button
                        type="button"
                        size="sm"
                        disabled={busy}
                        onClick={() => void advanceOrder(order)}
                      >
                        {isAdvancing && (
                          <Loader2
                            size={14}
                            aria-hidden="true"
                            className="ms-1 animate-spin motion-reduce:animate-none"
                          />
                        )}
                        {isAdvancing ? "در حال به‌روزرسانی..." : advanceLabel}
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => setSelectedOrderId(order.id)}
                    >
                      <Eye size={16} aria-hidden="true" className="ms-1" />
                      جزئیات
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {(loadState === "ready" || loadState === "stale") && (
          <Pagination
            currentPage={safePage}
            totalPages={totalPages}
            onPageChange={(nextPage) => {
              setFetching(true);
              setLoadError(undefined);
              setPage(nextPage);
            }}
          />
        )}
      </Card>
    </>
  );
}
