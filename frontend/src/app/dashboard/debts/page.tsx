"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  CheckCircle2,
  CreditCard,
  Eye,
  RefreshCw,
  Search,
  User,
  Wallet,
  X,
} from "lucide-react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { getDebts } from "@/store/customerDebt/action";
import { DEBT_PAGE_SIZE, debtPageInfo } from "@/features/customer-debt/pagination";
import {
  DEBT_STATUS_FILTERS,
  DEBT_STATUS_FILTER_LABELS,
  debtAgeLabel,
  debtProgressPercent,
  isDebtOverdue,
  toDebtStatusFilter,
  type DebtStatusFilter,
} from "@/features/customer-debt/display";
import type { CustomerDebtItemType } from "@/features/customer-debt/schemas";
import SettleDebtModal from "@/features/customer-debt/SettleDebtModal";
import {
  classifyDebtsResult,
  debtsFailureView,
  initialDebtsView,
  type DebtsView,
} from "@/features/customer-debt/load-state";
import { customerInitial } from "@/features/customer/display";
import { formatFaDateTime } from "@/features/order/constants";
import { formatNumber, formatPrice } from "@/libs/price";
import { notifyError } from "@/libs/toast";
import Pagination from "@/components/dashboard/Pagination";
import PlanUpgradePrompt from "@/components/subscription/PlanUpgradePrompt";
import OrderDetailModal from "@/components/orders/OrderDetailModal";
import StatCard from "@/components/dashboard/StatCard";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { canUseCapability } from "@/features/employee/capabilities";
import { cn } from "@/libs/utils";

export default function CustomerDebtsPage() {
  const searchParams = useSearchParams();
  const dispatch = useAppDispatch();
  const { items, total, totals, pending } = useAppSelector((s) => s.customerDebt);
  const user = useAppSelector((s) => s.user.user);
  const canSettle = canUseCapability(user, "debts:write");

  // Deep links land pre-filtered: `?customerId=` from a customer profile,
  // `?status=open` from anywhere that means "show me what is still owed".
  const [search, setSearch] = useState(() => searchParams.get("search") ?? "");
  const [debouncedSearch, setDebouncedSearch] = useState(
    () => searchParams.get("search") ?? "",
  );
  const [statusFilter, setStatusFilter] = useState<DebtStatusFilter>(() =>
    toDebtStatusFilter(searchParams.get("status")),
  );
  const [customerId, setCustomerId] = useState<string | null>(
    () => searchParams.get("customerId"),
  );
  const [page, setPage] = useState(1);
  const [view, setView] = useState<DebtsView>(() => initialDebtsView(items.length > 0));
  const { totalPages, safePage } = debtPageInfo(total, DEBT_PAGE_SIZE, page);
  const [settleDebt, setSettleDebt] = useState<CustomerDebtItemType | null>(null);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 400);
    return () => clearTimeout(t);
  }, [search]);

  const itemsEmptyRef = useRef(true);
  itemsEmptyRef.current = items.length === 0;

  const load = useCallback(() => {
    if (itemsEmptyRef.current) setView({ status: "loading" });
    dispatch(
      getDebts({
        page: safePage,
        search: debouncedSearch || undefined,
        customerId: customerId ?? undefined,
        status: statusFilter,
      }),
    )
      .unwrap()
      .then(() => setView(classifyDebtsResult({ ok: true })))
      .catch((err) => {
        const hasRows = !itemsEmptyRef.current;
        if (hasRows) notifyError(err, "بروزرسانی بدهی‌ها انجام نشد");
        setView(debtsFailureView(err, hasRows));
      });
  }, [dispatch, safePage, debouncedSearch, customerId, statusFilter]);

  useEffect(() => {
    load();
  }, [load]);

  const pickStatus = (next: DebtStatusFilter) => {
    setStatusFilter(next);
    setPage(1);
  };

  const clearFilters = () => {
    setSearch("");
    setDebouncedSearch("");
    setStatusFilter("all");
    setCustomerId(null);
    setPage(1);
  };

  const hasFilters = search.trim() !== "" || statusFilter !== "all" || !!customerId;

  return (
    <>
      <SettleDebtModal
        orderId={settleDebt?.orderId ?? null}
        balance={settleDebt?.balance}
        total={settleDebt?.total}
        paid={settleDebt?.paid}
        customerName={settleDebt?.customerName}
        customerPhone={settleDebt?.customerPhone}
        orderNumber={settleDebt?.orderNumber}
        onClose={() => setSettleDebt(null)}
        onSettled={load}
      />
      <OrderDetailModal
        orderId={selectedOrderId}
        onClose={() => setSelectedOrderId(null)}
        onChanged={load}
      />

      <div className="space-y-6">
        {totals && (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <StatCard
              icon={<Wallet size={20} />}
              label="جمع مانده بدهی"
              value={formatPrice(totals.balance)}
            />
            <StatCard
              icon={<CreditCard size={20} />}
              label="بدهی باز"
              value={`${formatNumber(totals.openCount ?? 0)} مورد`}
            />
            <StatCard
              icon={<User size={20} />}
              label="مشتری بدهکار"
              value={`${formatNumber(totals.debtorsCount ?? 0)} نفر`}
            />
            <StatCard
              icon={<CheckCircle2 size={20} />}
              label="پرداخت‌شده"
              value={formatPrice(totals.paid)}
            />
          </div>
        )}

        <Card>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
            <h1 className="text-lg font-bold text-stone-900 dark:text-stone-100 flex items-center gap-2">
              <CreditCard size={20} className="text-ember-600 dark:text-ember-200" />
              بدهی مشتریان
            </h1>
            <button
              type="button"
              onClick={load}
              disabled={pending}
              className="inline-flex items-center gap-2 min-h-9 px-4 py-2 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-700 dark:text-stone-300 hover:border-ember-500 transition motion-reduce:transition-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <RefreshCw size={16} className={pending ? "animate-spin" : ""} />
              بروزرسانی
            </button>
          </div>

          <div className="flex flex-col gap-3 mb-4">
            <div className="relative w-full">
              <Search
                size={18}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 dark:text-stone-500"
              />
              <input
                type="text"
                placeholder="جستجو با نام، تلفن یا شماره سفارش..."
                aria-label="جستجوی بدهی‌ها"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-10 pr-10 py-2 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none text-sm text-stone-800 dark:text-stone-100"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  aria-label="پاک کردن جستجو"
                  className="absolute left-2 top-1/2 -translate-y-1/2 inline-flex items-center justify-center w-7 h-7 rounded-lg text-stone-400 hover:text-stone-600 dark:text-stone-400 dark:hover:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/10 transition motion-reduce:transition-none cursor-pointer"
                >
                  <X size={16} />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="فیلتر وضعیت بدهی">
              {DEBT_STATUS_FILTERS.map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={statusFilter === value}
                  onClick={() => pickStatus(value)}
                  className={cn(
                    "inline-flex items-center gap-1.5 min-h-9 px-3 py-1.5 rounded-xl text-sm transition motion-reduce:transition-none cursor-pointer",
                    statusFilter === value
                      ? "bg-ember-500 text-white"
                      : "border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-stone-600 dark:text-stone-300 hover:border-ember-500",
                  )}
                >
                  {DEBT_STATUS_FILTER_LABELS[value]}
                  {value === "open" && totals && (
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-xs font-medium",
                        statusFilter === value
                          ? "bg-white/20 text-white"
                          : "bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300",
                      )}
                    >
                      {formatNumber(totals.openCount ?? 0)}
                    </span>
                  )}
                </button>
              ))}
              {customerId && (
                <span className="inline-flex items-center gap-2 min-h-9 px-3 py-1.5 rounded-xl bg-ember-100 dark:bg-ember-500/15 text-ember-700 dark:text-ember-100 text-sm">
                  فقط بدهی‌های این مشتری
                  <button
                    type="button"
                    onClick={() => {
                      setCustomerId(null);
                      setPage(1);
                    }}
                    aria-label="حذف فیلتر مشتری"
                    className="inline-flex items-center justify-center w-6 h-6 rounded-md hover:bg-ember-500/10 transition motion-reduce:transition-none cursor-pointer"
                  >
                    <X size={14} />
                  </button>
                </span>
              )}
            </div>
          </div>

          {view.status === "plan-limit" ? (
            <PlanUpgradePrompt
              title="بدهی مشتریان در پلن فعلی فعال نیست"
              description="برای مشاهده و تسویه بدهی مشتریان، پلن اشتراک خود را ارتقا دهید."
              requiredPlan={view.requiredPlan}
            />
          ) : view.status === "loading" ? (
            <p className="text-center py-10 text-sm text-stone-500 dark:text-stone-400">
              در حال دریافت...
            </p>
          ) : view.status === "error" ? (
            <div className="text-center py-10 space-y-3">
              <p className="text-sm text-red-600 dark:text-red-400">{view.message}</p>
              <Button type="button" size="sm" onClick={load}>
                تلاش مجدد
              </Button>
            </div>
          ) : (
            <>
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-sm text-right">
                  <thead className="text-xs uppercase text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-white/10">
                    <tr>
                      <th className="px-4 py-3">مشتری</th>
                      <th className="px-4 py-3 text-center">سفارش</th>
                      <th className="px-4 py-3">پیشرفت پرداخت</th>
                      <th className="px-4 py-3 text-center">مانده بدهی</th>
                      <th className="px-4 py-3 text-center">وضعیت</th>
                      <th className="px-4 py-3 text-center">اکشن</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((d) => (
                      <DebtRow
                        key={d.orderId}
                        debt={d}
                        canSettle={canSettle}
                        onSettle={() => setSettleDebt(d)}
                        onViewOrder={() => setSelectedOrderId(d.orderId)}
                      />
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="md:hidden space-y-3">
                {items.map((d) => (
                  <DebtCard
                    key={d.orderId}
                    debt={d}
                    canSettle={canSettle}
                    onSettle={() => setSettleDebt(d)}
                    onViewOrder={() => setSelectedOrderId(d.orderId)}
                  />
                ))}
              </div>

              {items.length === 0 && (
                <div className="flex flex-col items-center gap-3 py-10 text-center">
                  <span
                    className={
                      statusFilter === "open" && !search && !customerId
                        ? "w-12 h-12 rounded-xl bg-green-100 dark:bg-green-500/15 text-green-700 dark:text-green-300 grid place-items-center"
                        : "w-12 h-12 rounded-xl bg-ember-100 dark:bg-ember-500/15 text-ember-700 dark:text-ember-100 grid place-items-center"
                    }
                  >
                    {statusFilter === "open" && !search && !customerId ? (
                      <CheckCircle2 size={22} />
                    ) : (
                      <CreditCard size={22} />
                    )}
                  </span>
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-stone-800 dark:text-stone-100">
                      {statusFilter === "open" && !search && !customerId
                        ? "همه بدهی‌ها تسویه شده‌اند"
                        : "بدهی‌ای پیدا نشد"}
                    </p>
                    <p className="text-xs text-stone-500 dark:text-stone-400">
                      {statusFilter === "open" && !search && !customerId
                        ? "بدهی بازی وجود ندارد؛ آفرین."
                        : "جستجو یا فیلتر دیگری را امتحان کنید."}
                    </p>
                  </div>
                  {hasFilters && (
                    <Button type="button" size="sm" variant="outline" onClick={clearFilters}>
                      پاک کردن فیلترها
                    </Button>
                  )}
                </div>
              )}

              <Pagination
                currentPage={safePage}
                totalPages={totalPages}
                onPageChange={setPage}
              />
            </>
          )}
        </Card>
      </div>
    </>
  );
}

function debtStatusBadge(debt: CustomerDebtItemType) {
  if (debt.balance <= 0) return <Badge tone="success">تسویه‌شده</Badge>;
  const overdue = debt.createdAt && isDebtOverdue(debt.createdAt);
  return <Badge tone={overdue ? "danger" : "warning"}>بدهی باز</Badge>;
}

function progressBar(debt: CustomerDebtItemType) {
  return (
    <div className="space-y-1 min-w-28">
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
      <p className="text-xs text-stone-500 dark:text-stone-400 whitespace-nowrap">
        {formatPrice(debt.paid)} از {formatPrice(debt.total)}
      </p>
    </div>
  );
}

function customerLink(debt: CustomerDebtItemType) {
  // One click to the profile: by id when the ledger resolved one, otherwise
  // the customers list pre-searched by phone (same 1-click landing).
  return debt.customerId
    ? `/dashboard/customers/${debt.customerId}`
    : `/dashboard/customers?search=${encodeURIComponent(debt.customerPhone)}`;
}

function DebtRow({
  debt,
  canSettle,
  onSettle,
  onViewOrder,
}: {
  debt: CustomerDebtItemType;
  canSettle: boolean;
  onSettle: () => void;
  onViewOrder: () => void;
}) {
  const open = debt.balance > 0;
  return (
    <tr className="border-b border-stone-100 dark:border-white/5 hover:bg-stone-50 dark:hover:bg-white/5 transition-colors motion-reduce:transition-none">
      <td className="px-4 py-3">
        <div className="flex items-center gap-3 min-w-0">
          <span
            aria-hidden="true"
            className="w-9 h-9 rounded-xl bg-ember-100 dark:bg-ember-500/15 text-ember-700 dark:text-ember-100 grid place-items-center font-bold shrink-0"
          >
            {customerInitial(debt.customerName, debt.customerPhone)}
          </span>
          <span className="min-w-0">
            <Link
              href={customerLink(debt)}
              className="block truncate font-medium text-stone-900 dark:text-stone-100 hover:text-ember-600 dark:hover:text-ember-200 transition motion-reduce:transition-none"
            >
              {debt.customerName || "—"}
            </Link>
            <span dir="ltr" className="block text-xs text-stone-500 dark:text-stone-400 text-right">
              {debt.customerPhone}
            </span>
          </span>
        </div>
      </td>
      <td className="px-4 py-3 text-center">
        <span dir="ltr" className="font-mono text-stone-600 dark:text-stone-300">
          {debt.orderNumber}
        </span>
        {debt.createdAt && (
          <span className="block text-xs text-stone-500 dark:text-stone-400 whitespace-nowrap">
            {debtAgeLabel(debt.createdAt)} ·{" "}
            {formatFaDateTime(debt.createdAt, { monthName: true, dateOnly: true })}
          </span>
        )}
      </td>
      <td className="px-4 py-3">{progressBar(debt)}</td>
      <td className="px-4 py-3 text-center font-bold text-stone-900 dark:text-stone-100 whitespace-nowrap">
        {formatPrice(debt.balance)}
      </td>
      <td className="px-4 py-3 text-center whitespace-nowrap">{debtStatusBadge(debt)}</td>
      <td className="px-4 py-3">
        <div className="flex justify-center gap-2 flex-wrap">
          {open && canSettle ? (
            <Button type="button" size="sm" onClick={onSettle}>
              تسویه
            </Button>
          ) : open ? (
            <span className="text-xs text-stone-500 dark:text-stone-400">فقط مشاهده</span>
          ) : null}
          <button
            type="button"
            onClick={onViewOrder}
            className="inline-flex items-center gap-1.5 min-h-9 px-3 py-1.5 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-700 dark:text-stone-200 hover:border-ember-500 transition motion-reduce:transition-none cursor-pointer active:scale-[0.98] motion-reduce:active:scale-100"
          >
            <Eye size={16} />
            سفارش
          </button>
        </div>
      </td>
    </tr>
  );
}

function DebtCard({
  debt,
  canSettle,
  onSettle,
  onViewOrder,
}: {
  debt: CustomerDebtItemType;
  canSettle: boolean;
  onSettle: () => void;
  onViewOrder: () => void;
}) {
  const open = debt.balance > 0;
  return (
    <div className="p-4 rounded-2xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 space-y-3">
      <div className="flex items-center gap-3 min-w-0">
        <span
          aria-hidden="true"
          className="w-11 h-11 rounded-xl bg-ember-100 dark:bg-ember-500/15 text-ember-700 dark:text-ember-100 grid place-items-center font-bold shrink-0"
        >
          {customerInitial(debt.customerName, debt.customerPhone)}
        </span>
        <span className="min-w-0 flex-1">
          <Link
            href={customerLink(debt)}
            className="block truncate font-medium text-stone-900 dark:text-stone-100"
          >
            {debt.customerName || "—"}
          </Link>
          <span dir="ltr" className="block text-xs text-stone-500 dark:text-stone-400 text-right">
            {debt.customerPhone}
          </span>
        </span>
        {debtStatusBadge(debt)}
      </div>

      <div className="flex items-center justify-between gap-2 text-xs text-stone-500 dark:text-stone-400">
        <span dir="ltr" className="font-mono">
          {debt.orderNumber}
        </span>
        {debt.createdAt && <span>{debtAgeLabel(debt.createdAt)}</span>}
      </div>

      {progressBar(debt)}

      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-stone-600 dark:text-stone-300">
          مانده:{" "}
          <span className="font-bold text-stone-900 dark:text-stone-100">
            {formatPrice(debt.balance)}
          </span>
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {open && canSettle && (
          <Button type="button" size="sm" onClick={onSettle}>
            تسویه بدهی
          </Button>
        )}
        <button
          type="button"
          onClick={onViewOrder}
          className="inline-flex items-center gap-1.5 min-h-9 px-3 py-1.5 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-700 dark:text-stone-200 hover:border-ember-500 transition motion-reduce:transition-none cursor-pointer active:scale-[0.98] motion-reduce:active:scale-100"
        >
          <Eye size={16} />
          مشاهده سفارش
        </button>
        <Link
          href={customerLink(debt)}
          className="inline-flex items-center gap-1.5 min-h-9 px-3 py-1.5 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-700 dark:text-stone-200 hover:border-ember-500 transition motion-reduce:transition-none active:scale-[0.98] motion-reduce:active:scale-100"
        >
          <User size={16} />
          پروفایل مشتری
        </Link>
      </div>
    </div>
  );
}
