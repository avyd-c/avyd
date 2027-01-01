"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  CreditCard,
  Eye,
  ShoppingCart,
} from "lucide-react";
import { useAppDispatch } from "@/store/hooks";
import { getDebts } from "@/store/customerDebt/action";
import { getOrders } from "@/store/order/action";
import {
  readCustomerOrdersPage,
  orderPaymentLabel,
  type CustomerOrderSummary,
} from "@/features/customer/history";
import {
  readDebtPage,
  DEBT_PAGE_SIZE,
  debtPageInfo,
} from "@/features/customer-debt/pagination";
import {
  debtAgeLabel,
  debtProgressPercent,
  isDebtOverdue,
} from "@/features/customer-debt/display";
import type { CustomerDebtItemType } from "@/features/customer-debt/schemas";
import SettleDebtModal from "@/features/customer-debt/SettleDebtModal";
import { orderStatusToTone } from "@/features/order/board";
import {
  formatFaDateTime,
  orderStatusLabel,
  orderTypeLabel,
} from "@/features/order/constants";
import { loadErrorMessage } from "@/features/dashboard/load-state";
import { formatNumber, formatPrice } from "@/libs/price";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import Pagination from "@/components/dashboard/Pagination";
import OrderDetailModal from "@/components/orders/OrderDetailModal";
import { ErrorState } from "@/components/ErrorState";

const ORDERS_PAGE_SIZE = 10;

type TabLoadState = "loading" | "ready" | "error";

/**
 * The profile's orders tab: this customer's orders, newest first, fetched
 * with the server-side `customerId` filter. Tapping a row opens the same
 * order detail the orders board uses — no page hop, no re-searching.
 */
export function CustomerOrdersTab({ customerId }: { customerId: string }) {
  const dispatch = useAppDispatch();
  const [items, setItems] = useState<CustomerOrderSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [state, setState] = useState<TabLoadState>("loading");
  const [error, setError] = useState<unknown>(undefined);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const seqRef = useRef(0);

  const load = useCallback(() => {
    const seq = ++seqRef.current;
    setState((prev) => (prev === "ready" ? prev : "loading"));
    dispatch(
      getOrders({ customerId, page, limit: ORDERS_PAGE_SIZE }),
    )
      .unwrap()
      .then((payload) => {
        if (seqRef.current !== seq) return;
        const data = readCustomerOrdersPage(payload);
        setItems(data.items);
        setTotal(data.total);
        setState("ready");
      })
      .catch((err) => {
        if (seqRef.current !== seq) return;
        setError(err);
        setState("error");
      });
  }, [dispatch, customerId, page]);

  useEffect(() => {
    load();
    return () => {
      seqRef.current += 1;
    };
  }, [load]);

  const totalPages = Math.max(1, Math.ceil(total / ORDERS_PAGE_SIZE));

  return (
    <div className="space-y-3">
      <OrderDetailModal
        orderId={selectedOrderId}
        onClose={() => setSelectedOrderId(null)}
        onChanged={load}
      />

      {state === "loading" && (
        <p className="text-center py-8 text-sm text-stone-500 dark:text-stone-400">
          در حال دریافت سفارش‌ها...
        </p>
      )}

      {state === "error" && (
        <ErrorState
          error={error}
          message={loadErrorMessage(error, "دریافت سفارش‌های مشتری انجام نشد")}
          onRetry={load}
        />
      )}

      {state === "ready" && items.length === 0 && (
        <div className="flex flex-col items-center gap-2 py-8 text-center">
          <span className="w-11 h-11 rounded-xl bg-ember-100 dark:bg-ember-500/15 text-ember-700 dark:text-ember-100 grid place-items-center">
            <ShoppingCart size={20} />
          </span>
          <p className="text-sm font-medium text-stone-800 dark:text-stone-100">
            هنوز سفارشی ثبت نشده
          </p>
          <p className="text-xs text-stone-500 dark:text-stone-400">
            سفارش‌های این مشتری اینجا نمایش داده می‌شوند.
          </p>
        </div>
      )}

      {items.map((order) => (
        <button
          key={order.id}
          type="button"
          onClick={() => setSelectedOrderId(order.id)}
          className="w-full flex items-center gap-3 p-4 rounded-2xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-right hover:border-ember-500/50 hover:shadow-sm transition motion-reduce:transition-none cursor-pointer active:scale-[0.99] motion-reduce:active:scale-100 min-h-14"
          aria-label={`مشاهده سفارش ${order.orderNumber}`}
        >
          <span className="w-10 h-10 rounded-xl bg-ember-100 dark:bg-ember-500/15 text-ember-700 dark:text-ember-100 grid place-items-center shrink-0">
            <ShoppingCart size={18} />
          </span>
          <span className="min-w-0 flex-1 space-y-1">
            <span className="flex flex-wrap items-center gap-2">
              <span dir="ltr" className="font-mono text-sm font-semibold text-stone-900 dark:text-stone-100">
                {order.orderNumber}
              </span>
              <Badge tone={orderStatusToTone(order.status)}>
                {orderStatusLabel(order.status)}
              </Badge>
            </span>
            <span className="block text-xs text-stone-500 dark:text-stone-400 truncate">
              {orderTypeLabel(order.type)}
              {order.itemsCount > 0
                ? ` · ${formatNumber(order.itemsCount)} قلم`
                : ""}
              {` · ${orderPaymentLabel(order.paymentMethod)}`}
              {order.createdAt
                ? ` · ${formatFaDateTime(order.createdAt, { monthName: true, dateOnly: true })}`
                : ""}
            </span>
          </span>
          <span className="shrink-0 text-end">
            <span className="block text-sm font-bold text-stone-900 dark:text-stone-100">
              {formatPrice(order.total)}
            </span>
            <span className="inline-flex items-center gap-1 text-xs text-stone-500 dark:text-stone-400">
              مشاهده
              <ChevronLeft size={14} />
            </span>
          </span>
        </button>
      ))}

      <Pagination
        currentPage={Math.min(page, totalPages)}
        totalPages={totalPages}
        onPageChange={setPage}
      />

      <Link
        href={`/dashboard/orders?customerId=${encodeURIComponent(customerId)}`}
        className="inline-flex items-center gap-2 min-h-11 px-4 py-2 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-700 dark:text-stone-200 hover:border-ember-500 transition motion-reduce:transition-none active:scale-[0.98] motion-reduce:active:scale-100"
      >
        مشاهده همه سفارش‌ها
        <ArrowLeft size={16} />
      </Link>
    </div>
  );
}

/**
 * The profile's debts tab: this customer's ledger rows (matched server-side
 * by CRM id only), each with its paid progress and a settle action that
 * opens the shared settle dialog inline.
 */
export function CustomerDebtsTab({
  customerId,
  canSettle,
  onSettled,
}: {
  customerId: string;
  canSettle: boolean;
  /** Refetch the profile header stats after a settlement lands. */
  onSettled?: () => void;
}) {
  const dispatch = useAppDispatch();
  const [items, setItems] = useState<CustomerDebtItemType[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  // Open debts first; settled rows join only on request.
  const [showSettled, setShowSettled] = useState(false);
  const [state, setState] = useState<TabLoadState>("loading");
  const [error, setError] = useState<unknown>(undefined);
  const [settleDebt, setSettleDebt] = useState<CustomerDebtItemType | null>(null);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const seqRef = useRef(0);

  const load = useCallback(() => {
    const seq = ++seqRef.current;
    setState((prev) => (prev === "ready" ? prev : "loading"));
    dispatch(
      getDebts({
        customerId,
        page,
        limit: DEBT_PAGE_SIZE,
        status: showSettled ? "all" : "open",
      }),
    )
      .unwrap()
      .then((payload) => {
        if (seqRef.current !== seq) return;
        const data = readDebtPage(payload);
        setItems(data.items);
        setTotal(data.total);
        setState("ready");
      })
      .catch((err) => {
        if (seqRef.current !== seq) return;
        // A plan without the debts feature is not an error to shout about:
        // the tab says so plainly instead of painting a retry button.
        setError(err);
        setState("error");
      });
  }, [dispatch, customerId, page, showSettled]);

  useEffect(() => {
    load();
    return () => {
      seqRef.current += 1;
    };
  }, [load]);

  const { totalPages, safePage } = debtPageInfo(total, DEBT_PAGE_SIZE, page);

  return (
    <div className="space-y-3">
      <SettleDebtModal
        orderId={settleDebt?.orderId ?? null}
        balance={settleDebt?.balance}
        total={settleDebt?.total}
        paid={settleDebt?.paid}
        customerName={settleDebt?.customerName}
        customerPhone={settleDebt?.customerPhone}
        orderNumber={settleDebt?.orderNumber}
        onClose={() => setSettleDebt(null)}
        onSettled={() => {
          load();
          onSettled?.();
        }}
      />
      <OrderDetailModal
        orderId={selectedOrderId}
        onClose={() => setSelectedOrderId(null)}
        onChanged={load}
      />

      <label className="flex items-center gap-2 min-h-11 text-sm text-stone-700 dark:text-stone-200 cursor-pointer">
        <input
          type="checkbox"
          checked={showSettled}
          onChange={(e) => {
            setShowSettled(e.target.checked);
            setPage(1);
          }}
          className="h-4 w-4 rounded border-stone-300 dark:border-white/10 text-ember-500 focus:ring-ember-500"
        />
        نمایش تسویه‌شده‌ها
      </label>

      {state === "loading" && (
        <p className="text-center py-8 text-sm text-stone-500 dark:text-stone-400">
          در حال دریافت بدهی‌ها...
        </p>
      )}

      {state === "error" && (
        <ErrorState
          error={error}
          message={loadErrorMessage(error, "دریافت بدهی‌های مشتری انجام نشد")}
          onRetry={load}
        />
      )}

      {state === "ready" && items.length === 0 && (
        <div className="flex flex-col items-center gap-2 py-8 text-center">
          <span className="w-11 h-11 rounded-xl bg-green-100 dark:bg-green-500/15 text-green-700 dark:text-green-300 grid place-items-center">
            <CheckCircle2 size={20} />
          </span>
          <p className="text-sm font-medium text-stone-800 dark:text-stone-100">
            {showSettled ? "بدهی‌ای ثبت نشده است" : "بدهی بازی ندارد"}
          </p>
          <p className="text-xs text-stone-500 dark:text-stone-400">
            {showSettled
              ? "این مشتری تا حالا بدهی‌ای نداشته است."
              : "این مشتری سفارش اعتباری تسویه‌نشده‌ای ندارد."}
          </p>
        </div>
      )}

      {items.map((debt) => {
        const open = debt.balance > 0;
        const overdue = open && debt.createdAt && isDebtOverdue(debt.createdAt);
        return (
          <div
            key={debt.orderId}
            className="p-4 rounded-2xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 space-y-3"
          >
            <div className="flex items-start gap-3">
              <span
                className={
                  open
                    ? "w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 grid place-items-center shrink-0"
                    : "w-10 h-10 rounded-xl bg-green-100 dark:bg-green-500/15 text-green-700 dark:text-green-300 grid place-items-center shrink-0"
                }
              >
                <CreditCard size={18} />
              </span>
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span dir="ltr" className="font-mono text-sm font-semibold text-stone-900 dark:text-stone-100">
                    {debt.orderNumber}
                  </span>
                  {open ? (
                    <Badge tone={overdue ? "danger" : "warning"}>بدهی باز</Badge>
                  ) : (
                    <Badge tone="success">تسویه‌شده</Badge>
                  )}
                  {debt.createdAt && (
                    <span className="text-xs text-stone-500 dark:text-stone-400">
                      {debtAgeLabel(debt.createdAt)}
                      {overdue ? " · نیازمند پیگیری" : ""}
                    </span>
                  )}
                </div>
                <div
                  className="h-2 rounded-full bg-stone-200 dark:bg-white/10 overflow-hidden"
                  role="progressbar"
                  aria-valuenow={debtProgressPercent(debt.total, debt.paid)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label="درصد پرداخت‌شده"
                >
                  <div
                    className="h-full rounded-full bg-ember-500 transition-all motion-reduce:transition-none"
                    style={{ width: `${debtProgressPercent(debt.total, debt.paid)}%` }}
                  />
                </div>
                <p className="text-xs text-stone-500 dark:text-stone-400">
                  پرداخت‌شده {formatPrice(debt.paid)} از {formatPrice(debt.total)}
                </p>
              </div>
              <div className="shrink-0 text-end">
                <p className="text-xs text-stone-500 dark:text-stone-400">مانده</p>
                <p className="text-base font-bold text-stone-900 dark:text-stone-100">
                  {formatPrice(debt.balance)}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {open && canSettle && (
                <Button type="button" size="sm" onClick={() => setSettleDebt(debt)}>
                  ثبت وصول
                </Button>
              )}
              <button
                type="button"
                onClick={() => setSelectedOrderId(debt.orderId)}
                className="inline-flex items-center gap-1.5 min-h-9 px-3 py-1.5 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-700 dark:text-stone-200 hover:border-ember-500 transition motion-reduce:transition-none cursor-pointer active:scale-[0.98] motion-reduce:active:scale-100"
              >
                <Eye size={16} />
                مشاهده سفارش
              </button>
            </div>
          </div>
        );
      })}

      <Pagination
        currentPage={safePage}
        totalPages={totalPages}
        onPageChange={setPage}
      />

      <Link
        href={`/dashboard/debts?customerId=${encodeURIComponent(customerId)}&status=${
          showSettled ? "all" : "open"
        }`}
        className="inline-flex items-center gap-2 min-h-11 px-4 py-2 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-700 dark:text-stone-200 hover:border-ember-500 transition motion-reduce:transition-none active:scale-[0.98] motion-reduce:active:scale-100"
      >
        مشاهده همه بدهی‌ها
        <ArrowLeft size={16} />
      </Link>
    </div>
  );
}
