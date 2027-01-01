"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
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
import { getCustomer } from "@/store/customer/action";
import { DEBT_PAGE_SIZE, debtPageInfo } from "@/features/customer-debt/pagination";
import {
  debtAgeLabel,
  debtFinancialStatusLabel,
  debtProgressPercent,
  groupDebtsByCustomer,
  isDebtOverdue,
  type DebtCustomerGroup,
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
import { CUSTOMERS_SEARCH_STORAGE_KEY } from "@/features/customer/list";
import { normalizeIranPhone } from "@/libs/phone";
import { formatFaDateTime } from "@/features/order/constants";
import { formatNumber, formatPrice, normalizeDigits } from "@/libs/price";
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

type DebtsTab = "open" | "settled";

export default function CustomerDebtsPage() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const dispatch = useAppDispatch();
  const { items, total, totals, pending } = useAppSelector((s) => s.customerDebt);
  const user = useAppSelector((s) => s.user.user);
  const canSettle = canUseCapability(user, "debts:write");

  // Deep links land pre-filtered: `?customerId=` from a customer profile,
  // `?status=open|settled` from anywhere that means "show me what is still
  // owed" (or its history). The tab writes both back to the URL so a reload
  // keeps the view; the search text itself never enters the URL.
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<DebtsTab>(() =>
    searchParams.get("status") === "settled" ? "settled" : "open",
  );
  const [customerId, setCustomerId] = useState<string | null>(
    () => searchParams.get("customerId"),
  );
  const [customerName, setCustomerName] = useState<string | null>(null);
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

  // Resolve the chip's customer name once per deep-linked customer.
  useEffect(() => {
    if (!customerId) {
      setCustomerName(null);
      return;
    }
    let cancelled = false;
    dispatch(getCustomer(customerId))
      .unwrap()
      .then((payload) => {
        if (cancelled) return;
        const data = (payload as { data?: { name?: string } })?.data;
        if (typeof data?.name === "string" && data.name) setCustomerName(data.name);
      })
      .catch(() => {
        if (!cancelled) setCustomerName(null);
      });
    return () => {
      cancelled = true;
    };
  }, [customerId, dispatch]);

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

  const writeUrl = useCallback(
    (next: { status?: DebtsTab; customerId?: string | null }) => {
      const params = new URLSearchParams();
      params.set("status", next.status ?? statusFilter);
      const cid = next.customerId !== undefined ? next.customerId : customerId;
      if (cid) params.set("customerId", cid);
      router.replace(`${pathname}?${params.toString()}`, { scroll: false });
    },
    [pathname, router, statusFilter, customerId],
  );

  const pickTab = (next: DebtsTab) => {
    setStatusFilter(next);
    setPage(1);
    writeUrl({ status: next });
  };

  const removeCustomerFilter = () => {
    setCustomerId(null);
    setCustomerName(null);
    setPage(1);
    writeUrl({ customerId: null });
  };

  const clearFilters = () => {
    setSearch("");
    setDebouncedSearch("");
    setStatusFilter("open");
    setCustomerId(null);
    setCustomerName(null);
    setPage(1);
    writeUrl({ status: "open", customerId: null });
  };

  const groups = groupDebtsByCustomer(items);
  const chipName =
    customerName ??
    (customerId ? items.find((d) => d.customerId === customerId)?.customerName : undefined);
  const highlightTerm = normalizeDigits(debouncedSearch).toLowerCase();
  const isHighlighted = (debt: CustomerDebtItemType) =>
    highlightTerm !== "" &&
    normalizeDigits(debt.orderNumber).toLowerCase().includes(highlightTerm);
  const canSettleRow = (debt: CustomerDebtItemType) =>
    canSettle && debt.balance > 0 && statusFilter === "open";

  const openEmpty = statusFilter === "open" && !search.trim() && !customerId;
  const searchEmpty = search.trim() !== "";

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
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
              <StatCard
                icon={<Wallet size={20} />}
                label="ماندهٔ مطالبات"
                value={formatPrice(totals.balance)}
              />
              <StatCard
                icon={<User size={20} />}
                label="مشتریان بدهکار"
                value={`${formatNumber(totals.debtorsCount ?? 0)} نفر`}
              />
              <StatCard
                icon={<CreditCard size={20} />}
                label="بدهی‌های باز"
                value={`${formatNumber(totals.openCount ?? 0)} مورد`}
              />
            </div>
            {(totals.unlinkedOpenCount ?? 0) > 0 && (
              <p className="inline-flex flex-wrap items-center gap-2 rounded-xl bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300 px-3 py-2 text-sm">
                <AlertTriangle size={16} className="shrink-0" />
                {formatNumber(totals.unlinkedOpenCount)} بدهی بدون اتصال به
                مشتری — نیازمند بررسی
              </p>
            )}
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
              className="inline-flex items-center gap-2 min-h-11 px-4 py-2 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-700 dark:text-stone-300 hover:border-ember-500 transition motion-reduce:transition-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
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
                  className="absolute left-2 top-1/2 -translate-y-1/2 inline-flex items-center justify-center w-9 h-9 rounded-lg text-stone-400 hover:text-stone-600 dark:text-stone-400 dark:hover:text-stone-200 hover:bg-stone-100 dark:hover:bg-white/10 transition motion-reduce:transition-none cursor-pointer"
                >
                  <X size={16} />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="تب بدهی‌ها">
              <button
                type="button"
                aria-pressed={statusFilter === "open"}
                onClick={() => pickTab("open")}
                className={cn(
                  "inline-flex items-center gap-1.5 min-h-11 px-3 py-1.5 rounded-xl text-sm transition motion-reduce:transition-none cursor-pointer",
                  statusFilter === "open"
                    ? "bg-ember-500 text-white"
                    : "border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-stone-600 dark:text-stone-300 hover:border-ember-500",
                )}
              >
                بدهی‌های باز
                {totals && (
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 text-xs font-medium",
                      statusFilter === "open"
                        ? "bg-white/20 text-white"
                        : "bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300",
                    )}
                  >
                    {formatNumber(totals.openCount ?? 0)}
                  </span>
                )}
              </button>
              <button
                type="button"
                aria-pressed={statusFilter === "settled"}
                onClick={() => pickTab("settled")}
                className={cn(
                  "inline-flex items-center gap-1.5 min-h-11 px-3 py-1.5 rounded-xl text-sm transition motion-reduce:transition-none cursor-pointer",
                  statusFilter === "settled"
                    ? "bg-ember-500 text-white"
                    : "border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-stone-600 dark:text-stone-300 hover:border-ember-500",
                )}
              >
                سابقه
              </button>
              {customerId && (
                <span className="inline-flex items-center gap-2 min-h-11 px-3 py-1.5 rounded-xl bg-ember-100 dark:bg-ember-500/15 text-ember-700 dark:text-ember-100 text-sm">
                  {chipName ? chipName : "فقط بدهی‌های این مشتری"}
                  <button
                    type="button"
                    onClick={removeCustomerFilter}
                    aria-label="حذف فیلتر مشتری"
                    className="inline-flex items-center justify-center w-9 h-9 rounded-md hover:bg-ember-500/10 transition motion-reduce:transition-none cursor-pointer"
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
                    {groups.map((group) => (
                      <GroupRows
                        key={group.customerId ?? "unlinked"}
                        group={group}
                        canSettleRow={canSettleRow}
                        isHighlighted={isHighlighted}
                        onSettle={setSettleDebt}
                        onViewOrder={setSelectedOrderId}
                      />
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="md:hidden space-y-4">
                {groups.map((group) => (
                  <div key={group.customerId ?? "unlinked"} className="space-y-3">
                    <GroupHeader group={group} />
                    <div className="space-y-3">
                      {group.debts.map((d) => (
                        <DebtCard
                          key={d.orderId}
                          debt={d}
                          canSettle={canSettleRow(d)}
                          highlighted={isHighlighted(d)}
                          onSettle={() => setSettleDebt(d)}
                          onViewOrder={() => setSelectedOrderId(d.orderId)}
                        />
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              {items.length === 0 && (
                <div className="flex flex-col items-center gap-3 py-10 text-center">
                  <span
                    className={
                      openEmpty
                        ? "w-12 h-12 rounded-xl bg-green-100 dark:bg-green-500/15 text-green-700 dark:text-green-300 grid place-items-center"
                        : "w-12 h-12 rounded-xl bg-ember-100 dark:bg-ember-500/15 text-ember-700 dark:text-ember-100 grid place-items-center"
                    }
                  >
                    {openEmpty ? <CheckCircle2 size={22} /> : <CreditCard size={22} />}
                  </span>
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-stone-800 dark:text-stone-100">
                      {openEmpty
                        ? "بدهی بازی وجود ندارد"
                        : searchEmpty
                          ? "نتیجه‌ای پیدا نشد"
                          : statusFilter === "settled" && !customerId
                            ? "سابقه‌ای ثبت نشده است"
                            : "بدهی‌ای پیدا نشد"}
                    </p>
                    <p className="text-xs text-stone-500 dark:text-stone-400">
                      {openEmpty
                        ? "همه بدهی‌ها تسویه شده‌اند؛ برای دیدن سابقه به تب سابقه بروید."
                        : searchEmpty
                          ? "نام، شماره یا شماره سفارش دیگری را امتحان کنید."
                          : "جستجو یا فیلتر دیگری را امتحان کنید."}
                    </p>
                  </div>
                  {openEmpty ? (
                    <Button type="button" size="sm" variant="outline" onClick={() => pickTab("settled")}>
                      مشاهده سابقه
                    </Button>
                  ) : statusFilter === "settled" && !searchEmpty && !customerId ? (
                    <Button type="button" size="sm" variant="outline" onClick={() => pickTab("open")}>
                      مشاهده بدهی‌های باز
                    </Button>
                  ) : (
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

function GroupHeader({ group }: { group: DebtCustomerGroup }) {
  const name = (
    <>
      <span className="font-semibold text-stone-900 dark:text-stone-100">
        {group.customerName}
      </span>
      <span className="text-stone-600 dark:text-stone-300">
        مانده: <span className="font-bold">{formatPrice(group.balance)}</span>
      </span>
      <span className="text-stone-500 dark:text-stone-400">
        {formatNumber(group.openCount)} بدهی باز
      </span>
    </>
  );
  return group.customerId ? (
    <Link
      href={`/dashboard/customers/${group.customerId}`}
      className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-stone-200 dark:border-white/10 bg-ember-50 dark:bg-white/5 px-3 py-2.5 text-sm hover:border-ember-500 transition motion-reduce:transition-none"
    >
      {name}
    </Link>
  ) : (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-stone-200 dark:border-white/10 bg-ember-50 dark:bg-white/5 px-3 py-2.5 text-sm">
      {name}
    </p>
  );
}

function GroupRows({
  group,
  canSettleRow,
  isHighlighted,
  onSettle,
  onViewOrder,
}: {
  group: DebtCustomerGroup;
  canSettleRow: (debt: CustomerDebtItemType) => boolean;
  isHighlighted: (debt: CustomerDebtItemType) => boolean;
  onSettle: (debt: CustomerDebtItemType) => void;
  onViewOrder: (orderId: string) => void;
}) {
  return (
    <>
      <tr className="bg-ember-50 dark:bg-white/5">
        <td colSpan={6} className="px-4 py-2.5">
          <GroupHeader group={group} />
        </td>
      </tr>
      {group.debts.map((d) => (
        <DebtRow
          key={d.orderId}
          debt={d}
          canSettle={canSettleRow(d)}
          highlighted={isHighlighted(d)}
          onSettle={() => onSettle(d)}
          onViewOrder={() => onViewOrder(d.orderId)}
        />
      ))}
    </>
  );
}

function debtStatusBadge(debt: CustomerDebtItemType) {
  const label = debtFinancialStatusLabel(debt);
  if (label === "تسویه‌شده") return <Badge tone="success">{label}</Badge>;
  if (label === "پرداخت جزئی") return <Badge tone="warning">{label}</Badge>;
  const overdue = debt.createdAt && isDebtOverdue(debt.createdAt);
  return <Badge tone={overdue ? "danger" : "warning"}>{label}</Badge>;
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

/**
 * One click to the customer: by id when the ledger resolved one, otherwise
 * the customers list pre-searched by phone. The phone never travels in the
 * URL — it is stashed (normalized) in session storage and the customers
 * page reads + removes it once as its initial search.
 */
function DebtCustomerLink({
  debt,
  className,
  children,
}: {
  debt: CustomerDebtItemType;
  className?: string;
  children: ReactNode;
}) {
  const router = useRouter();
  if (debt.customerId) {
    return (
      <Link href={`/dashboard/customers/${debt.customerId}`} className={className}>
        {children}
      </Link>
    );
  }
  return (
    <Link
      href="/dashboard/customers"
      className={className}
      onClick={(e) => {
        e.preventDefault();
        try {
          if (debt.customerPhone.trim()) {
            window.sessionStorage.setItem(
              CUSTOMERS_SEARCH_STORAGE_KEY,
              normalizeIranPhone(debt.customerPhone),
            );
          }
        } catch {
          // Storage unavailable (private mode): land unfiltered.
        }
        router.push("/dashboard/customers");
      }}
    >
      {children}
    </Link>
  );
}

function DebtRow({
  debt,
  canSettle,
  highlighted,
  onSettle,
  onViewOrder,
}: {
  debt: CustomerDebtItemType;
  canSettle: boolean;
  highlighted: boolean;
  onSettle: () => void;
  onViewOrder: () => void;
}) {
  const open = debt.balance > 0;
  return (
    <tr
      className={cn(
        "border-b border-stone-100 dark:border-white/5 hover:bg-stone-50 dark:hover:bg-white/5 transition-colors motion-reduce:transition-none",
        highlighted && "bg-ember-50 dark:bg-ember-500/10",
      )}
    >
      <td className="px-4 py-3">
        <div className="flex items-center gap-3 min-w-0">
          <span
            aria-hidden="true"
            className="w-9 h-9 rounded-xl bg-ember-100 dark:bg-ember-500/15 text-ember-700 dark:text-ember-100 grid place-items-center font-bold shrink-0"
          >
            {customerInitial(debt.customerName, debt.customerPhone)}
          </span>
          <span className="min-w-0">
            <DebtCustomerLink
              debt={debt}
              className="block truncate font-medium text-stone-900 dark:text-stone-100 hover:text-ember-600 dark:hover:text-ember-200 transition motion-reduce:transition-none"
            >
              {debt.customerName || "—"}
            </DebtCustomerLink>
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
          <button
            type="button"
            onClick={onViewOrder}
            className="inline-flex items-center gap-1.5 min-h-11 px-3 py-1.5 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-700 dark:text-stone-200 hover:border-ember-500 transition motion-reduce:transition-none cursor-pointer active:scale-[0.98] motion-reduce:active:scale-100"
          >
            <Eye size={16} />
            جزئیات
          </button>
          {open && canSettle ? (
            <Button type="button" size="sm" onClick={onSettle} className="min-h-11">
              ثبت وصول
            </Button>
          ) : open ? (
            <span className="text-xs text-stone-500 dark:text-stone-400">فقط مشاهده</span>
          ) : null}
        </div>
      </td>
    </tr>
  );
}

function DebtCard({
  debt,
  canSettle,
  highlighted,
  onSettle,
  onViewOrder,
}: {
  debt: CustomerDebtItemType;
  canSettle: boolean;
  highlighted: boolean;
  onSettle: () => void;
  onViewOrder: () => void;
}) {
  const open = debt.balance > 0;
  return (
    <div
      className={cn(
        "p-4 rounded-2xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 space-y-3",
        highlighted && "ring-2 ring-ember-500",
      )}
    >
      <div className="flex items-center gap-3 min-w-0">
        <span
          aria-hidden="true"
          className="w-11 h-11 rounded-xl bg-ember-100 dark:bg-ember-500/15 text-ember-700 dark:text-ember-100 grid place-items-center font-bold shrink-0"
        >
          {customerInitial(debt.customerName, debt.customerPhone)}
        </span>
        <span className="min-w-0 flex-1">
          <DebtCustomerLink
            debt={debt}
            className="block truncate font-medium text-stone-900 dark:text-stone-100"
          >
            {debt.customerName || "—"}
          </DebtCustomerLink>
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
        <button
          type="button"
          onClick={onViewOrder}
          className="inline-flex items-center gap-1.5 min-h-11 px-3 py-1.5 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-700 dark:text-stone-200 hover:border-ember-500 transition motion-reduce:transition-none cursor-pointer active:scale-[0.98] motion-reduce:active:scale-100"
        >
          <Eye size={16} />
          جزئیات
        </button>
        {open && canSettle && (
          <Button type="button" size="sm" onClick={onSettle} className="min-h-11">
            ثبت وصول
          </Button>
        )}
        <DebtCustomerLink
          debt={debt}
          className="inline-flex items-center gap-1.5 min-h-11 px-3 py-1.5 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-700 dark:text-stone-200 hover:border-ember-500 transition motion-reduce:transition-none active:scale-[0.98] motion-reduce:active:scale-100"
        >
          <User size={16} />
          پروفایل مشتری
        </DebtCustomerLink>
      </div>
    </div>
  );
}
