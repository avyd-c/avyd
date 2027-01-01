"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Archive,
  Contact,
  Eye,
  MessageCircle,
  MoreHorizontal,
  Phone,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  createCustomer,
  deleteCustomer,
  getCustomers,
} from "@/store/customer/action";
import {
  CUSTOMER_PAGE_SIZE,
  CUSTOMERS_SEARCH_STORAGE_KEY,
  buildCustomerListQuery,
  customerListView,
  customerPageInfo,
} from "@/features/customer/list";
import {
  customerInitial,
  customerTelHref,
  customerWhatsappHref,
  ordersCountLabel,
} from "@/features/customer/display";
import { CustomerForm } from "@/features/customer/forms/CustomerForm";
import type { CustomerType } from "@/features/customer/types";
import { formatFaDateTime } from "@/features/order/constants";
import { formatNumber, formatPrice } from "@/libs/price";
import { notifySuccess, notifyError } from "@/libs/toast";
import ConfirmDialog from "@/components/ConfirmDialog";
import Modal from "@/components/Modal";
import Pagination from "@/components/dashboard/Pagination";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { ErrorState, StaleNotice } from "@/components/ErrorState";
import { cn } from "@/libs/utils";

const iconActionClass =
  "inline-flex items-center justify-center w-9 h-9 rounded-lg transition motion-reduce:transition-none cursor-pointer active:scale-[0.97] motion-reduce:active:scale-100";

function DebtBadge({ customer }: { customer: CustomerType }) {
  if (customer.stats.debtBalance > 0) {
    return (
      <Badge tone="danger">
        بدهی {formatPrice(customer.stats.debtBalance)}
      </Badge>
    );
  }
  return <Badge tone="success">بدون بدهی</Badge>;
}

export default function CustomersPage() {
  const searchParams = useSearchParams();
  const dispatch = useAppDispatch();
  const { items, total, pending, error, lastError } = useAppSelector(
    (state) => state.customer,
  );
  const role = useAppSelector((state) => state.user.user?.role);
  const canManage = role === "user" || role === "admin";

  // The search text is local state only — it never enters the URL. A debts
  // row hands an unlinked customer's phone over via session storage; read
  // + remove it once on mount as the initial search (effect, not the
  // initializer, so server and first client paint agree).
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");

  useEffect(() => {
    try {
      const handedOff = window.sessionStorage.getItem(
        CUSTOMERS_SEARCH_STORAGE_KEY,
      );
      window.sessionStorage.removeItem(CUSTOMERS_SEARCH_STORAGE_KEY);
      if (handedOff) {
        setSearch(handedOff);
        setDebounced(handedOff);
      }
    } catch {
      // Storage unavailable: land unfiltered.
    }
  }, []);
  const [hasDebt, setHasDebt] = useState(
    () => searchParams.get("hasDebt") === "1",
  );
  const [page, setPage] = useState(1);
  const [archivedView, setArchivedView] = useState(
    () => searchParams.get("archived") === "true",
  );
  const [createOpen, setCreateOpen] = useState(false);
  const [archiveTarget, setArchiveTarget] = useState<CustomerType | null>(null);
  const [moreOpenId, setMoreOpenId] = useState<string | null>(null);
  const [restoringId, setRestoringId] = useState<string | null>(null);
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
          hasDebt,
          archived: archivedView,
          page,
          limit: CUSTOMER_PAGE_SIZE,
        }),
      ),
    );
  }, [dispatch, debounced, hasDebt, archivedView, page]);

  useEffect(() => {
    load();
  }, [load]);

  const { totalPages, safePage } = customerPageInfo(
    total,
    page,
    CUSTOMER_PAGE_SIZE,
  );
  useEffect(() => {
    if (page !== safePage) setPage(safePage);
  }, [page, safePage]);

  const view = customerListView({
    pending: pending || !requested,
    error,
    count: items.length,
  });

  // Archiving is the soft DELETE: the row, its orders and its debts stay,
  // and a customer with open debt answers 409 — the server's (translated)
  // message is surfaced verbatim by notifyError.
  const confirmArchive = () => {
    if (!archiveTarget) return;
    dispatch(deleteCustomer(archiveTarget._id))
      .unwrap()
      .then((res) => {
        notifySuccess(res.message, "مشتری بایگانی شد");
        load();
      })
      .catch((err) => notifyError(err, "بایگانی مشتری انجام نشد"))
      .finally(() => setArchiveTarget(null));
  };

  // No restore route exists; recreating with the same phone is the existing
  // restore flow (the server clears the soft-delete marker on that pair).
  const restoreCustomer = (customer: CustomerType) => {
    if (restoringId) return;
    setRestoringId(customer._id);
    dispatch(
      createCustomer({
        name: customer.name || customer.phone,
        phone: customer.phone,
      }),
    )
      .unwrap()
      .then((res) => {
        notifySuccess(res.message, "مشتری بازگردانی شد");
        load();
      })
      .catch((err) => notifyError(err, "بازگردانی مشتری انجام نشد"))
      .finally(() => setRestoringId(null));
  };

  const clearFilters = () => {
    setSearch("");
    setDebounced("");
    setHasDebt(false);
    setArchivedView(false);
    setPage(1);
  };

  const hasFilters = search.trim() !== "" || hasDebt || archivedView;

  return (
    <>
      <ConfirmDialog
        isOpen={!!archiveTarget}
        title="بایگانی مشتری"
        description={`«${archiveTarget?.name ?? ""}» بایگانی شود؟ بایگانی، مشتری را حذف نمی‌کند؛ سفارش‌ها و بدهی‌های قبلی حفظ می‌شوند و مشتری از فهرست فعال‌ها خارج می‌شود.`}
        confirmText="بله، بایگانی کن"
        cancelText="لغو"
        pending={pending}
        onConfirm={confirmArchive}
        onCancel={() => setArchiveTarget(null)}
      />
      <Modal
        isOpen={createOpen}
        onClose={() => setCreateOpen(false)}
        title="مشتری جدید"
        maxWidth="max-w-md"
        mobileSheet
      >
        <div className="max-h-[calc(92dvh-9rem)] sm:max-h-[calc(90vh-9rem)] overflow-y-auto">
          <CustomerForm
            onDone={() => {
              setCreateOpen(false);
              load();
            }}
          />
        </div>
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
                {archivedView
                  ? `${formatNumber(total)} مشتری بایگانی‌شده`
                  : `${formatNumber(total)} مشتری ثبت شده`}
                {hasDebt ? " — فقط بدهکارها" : ""}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={load}
                disabled={pending}
                className="inline-flex items-center gap-2 min-h-9 px-4 py-2 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-700 dark:text-stone-300 hover:border-ember-500 transition motion-reduce:transition-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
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

          <div className="flex flex-col gap-3 mb-4">
            <div className="relative w-full">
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

            <div
              className="flex flex-wrap items-center gap-2"
              role="group"
              aria-label="فیلتر مشتریان"
            >
              <button
                type="button"
                aria-pressed={!hasDebt}
                onClick={() => {
                  setHasDebt(false);
                  setPage(1);
                }}
                className={cn(
                  "inline-flex items-center gap-1.5 min-h-9 px-3 py-1.5 rounded-xl text-sm transition motion-reduce:transition-none cursor-pointer",
                  !hasDebt
                    ? "bg-ember-500 text-white"
                    : "border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-stone-600 dark:text-stone-300 hover:border-ember-500",
                )}
              >
                همه مشتریان
              </button>
              <button
                type="button"
                aria-pressed={hasDebt}
                onClick={() => {
                  setHasDebt(true);
                  setPage(1);
                }}
                className={cn(
                  "inline-flex items-center gap-1.5 min-h-9 px-3 py-1.5 rounded-xl text-sm transition motion-reduce:transition-none cursor-pointer",
                  hasDebt
                    ? "bg-ember-500 text-white"
                    : "border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-stone-600 dark:text-stone-300 hover:border-ember-500",
                )}
              >
                <Wallet size={16} />
                فقط بدهکارها
              </button>
            </div>

            <div
              className="flex flex-wrap items-center gap-2"
              role="group"
              aria-label="وضعیت بایگانی مشتریان"
            >
              <button
                type="button"
                aria-pressed={!archivedView}
                onClick={() => {
                  setArchivedView(false);
                  setPage(1);
                }}
                className={cn(
                  "inline-flex items-center gap-1.5 min-h-9 px-3 py-1.5 rounded-xl text-sm transition motion-reduce:transition-none cursor-pointer",
                  !archivedView
                    ? "bg-ember-500 text-white"
                    : "border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-stone-600 dark:text-stone-300 hover:border-ember-500",
                )}
              >
                فعال
              </button>
              <button
                type="button"
                aria-pressed={archivedView}
                onClick={() => {
                  setArchivedView(true);
                  setPage(1);
                }}
                className={cn(
                  "inline-flex items-center gap-1.5 min-h-9 px-3 py-1.5 rounded-xl text-sm transition motion-reduce:transition-none cursor-pointer",
                  archivedView
                    ? "bg-ember-500 text-white"
                    : "border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-stone-600 dark:text-stone-300 hover:border-ember-500",
                )}
              >
                <Archive size={16} />
                بایگانی‌شده
              </button>
            </div>
          </div>

          {view.state === "stale" && (
            <div className="mb-4">
              <StaleNotice onRetry={load} />
            </div>
          )}

          <div className="hidden sm:block overflow-x-auto">
            <table className="w-full text-sm text-right">
              <thead className="text-xs uppercase text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-white/10">
                <tr>
                  <th className="px-4 py-3">مشتری</th>
                  <th className="px-4 py-3 text-center">سفارش‌ها</th>
                  <th className="px-4 py-3 text-center">جمع خرید</th>
                  <th className="px-4 py-3 text-center">بدهی</th>
                  <th className="px-4 py-3 text-center">آخرین سفارش</th>
                  <th className="px-4 py-3 text-center">اکشن</th>
                </tr>
              </thead>
              <tbody>
                {items.map((customer) => {
                  const tel = customerTelHref(customer.phone);
                  const whatsapp = customerWhatsappHref(customer.phone);
                  return (
                    <tr
                      key={customer._id}
                      className="border-b border-stone-100 dark:border-white/5 hover:bg-stone-50 dark:hover:bg-white/5 transition-colors motion-reduce:transition-none"
                    >
                      <td className="px-4 py-3 max-w-xs">
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            aria-hidden="true"
                            className="w-9 h-9 rounded-xl bg-ember-100 dark:bg-ember-500/15 text-ember-700 dark:text-ember-100 grid place-items-center font-bold shrink-0"
                          >
                            {customerInitial(customer.name, customer.phone)}
                          </span>
                          <span className="min-w-0">
                            <Link
                              href={`/dashboard/customers/${customer._id}`}
                              className="block truncate font-medium text-stone-900 dark:text-stone-100 hover:text-ember-600 dark:hover:text-ember-200 transition motion-reduce:transition-none"
                            >
                              {customer.name || "بدون نام"}
                            </Link>
                            <span
                              dir="ltr"
                              className="block text-xs text-stone-500 dark:text-stone-400 text-right"
                            >
                              {customer.phone || "—"}
                            </span>
                            {archivedView && (
                              <span className="mt-1 block">
                                <Badge tone="neutral">بایگانی‌شده</Badge>
                              </span>
                            )}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-center text-stone-600 dark:text-stone-300 whitespace-nowrap">
                        {ordersCountLabel(customer.stats.ordersCount)}
                      </td>
                      <td className="px-4 py-3 text-center text-stone-600 dark:text-stone-300 whitespace-nowrap">
                        {customer.stats.totalSpent > 0
                          ? formatPrice(customer.stats.totalSpent)
                          : "—"}
                      </td>
                      <td className="px-4 py-3 text-center whitespace-nowrap">
                        <DebtBadge customer={customer} />
                      </td>
                      <td className="px-4 py-3 text-center text-xs text-stone-500 dark:text-stone-400 whitespace-nowrap">
                        {customer.stats.lastOrderAt
                          ? formatFaDateTime(customer.stats.lastOrderAt, {
                              monthName: true,
                              dateOnly: true,
                            })
                          : "—"}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-col items-center gap-1">
                         <div className="flex justify-center gap-1">
                          {!archivedView && (
                          <Link
                            href={`/dashboard/customers/${customer._id}`}
                            className={cn(
                              iconActionClass,
                              "text-ember-600 dark:text-ember-200 hover:bg-ember-500/10",
                            )}
                            aria-label={`مشاهده پروفایل ${customer.name || customer.phone || "مشتری"}`}
                            title="مشاهده پروفایل، سفارش‌ها و بدهی‌ها"
                          >
                            <Eye size={18} />
                          </Link>
                          )}
                          {tel && (
                            <a
                              href={tel}
                              className={cn(
                                iconActionClass,
                                "text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-white/10",
                              )}
                              aria-label={`تماس با ${customer.name || customer.phone}`}
                              title="تماس"
                            >
                              <Phone size={18} />
                            </a>
                          )}
                          {whatsapp && (
                            <a
                              href={whatsapp}
                              target="_blank"
                              rel="noreferrer"
                              className={cn(
                                iconActionClass,
                                "text-green-600 dark:text-green-400 hover:bg-green-500/10",
                              )}
                              aria-label={`پیام واتس‌اپ به ${customer.name || customer.phone}`}
                              title="واتس‌اپ"
                            >
                              <MessageCircle size={18} />
                            </a>
                          )}
                          {canManage && archivedView && (
                            <Button
                              type="button"
                              size="sm"
                              className="gap-1.5 min-h-9"
                              disabled={restoringId === customer._id}
                              onClick={() => restoreCustomer(customer)}
                            >
                              <RotateCcw size={14} />
                              {restoringId === customer._id
                                ? "لطفا صبر کنید..."
                                : "بازگردانی"}
                            </Button>
                          )}
                          {canManage && !archivedView && (
                            <button
                              type="button"
                              aria-haspopup="menu"
                              aria-expanded={moreOpenId === customer._id}
                              className="inline-flex items-center gap-1 min-h-9 px-2.5 rounded-lg border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-xs text-stone-700 dark:text-stone-200 hover:border-ember-500 transition motion-reduce:transition-none cursor-pointer active:scale-[0.97] motion-reduce:active:scale-100"
                              onClick={() =>
                                setMoreOpenId((prev) =>
                                  prev === customer._id ? null : customer._id,
                                )
                              }
                              aria-label={`اقدام‌های بیشتر برای ${customer.name || customer.phone || "مشتری"}`}
                            >
                              <MoreHorizontal size={16} />
                              اقدام‌های بیشتر
                            </button>
                          )}
                         </div>
                         {canManage && !archivedView && moreOpenId === customer._id && (
                           <div
                             role="menu"
                             aria-label="اقدام‌های بیشتر"
                             className="rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 shadow-sm p-1"
                           >
                             <button
                               type="button"
                               role="menuitem"
                               className="flex w-full items-center gap-2 min-h-11 px-3 py-2 rounded-lg text-sm text-red-600 dark:text-red-400 hover:bg-red-500/10 transition motion-reduce:transition-none cursor-pointer"
                               onClick={() => {
                                 setMoreOpenId(null);
                                 setArchiveTarget(customer);
                               }}
                             >
                               <Archive size={16} />
                               بایگانی مشتری
                             </button>
                           </div>
                         )}
                        </div>
                      </td>
                    </tr>
                  );
                })}

                {items.length === 0 && (
                  <tr>
                    <td
                      colSpan={6}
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

          <div className="sm:hidden space-y-3">
            {view.state === "loading" && items.length === 0 && (
              <p className="text-center py-8 text-sm text-stone-500 dark:text-stone-400">
                در حال دریافت...
              </p>
            )}
            {view.state === "error" && items.length === 0 && (
              <ErrorState
                error={lastError}
                message={view.message ?? "دریافت مشتریان انجام نشد"}
                onRetry={load}
              />
            )}
            {items.map((customer) => {
              const tel = customerTelHref(customer.phone);
              const whatsapp = customerWhatsappHref(customer.phone);
              return (
                <div
                  key={customer._id}
                  className="p-4 rounded-2xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 space-y-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      aria-hidden="true"
                      className="w-11 h-11 rounded-xl bg-ember-100 dark:bg-ember-500/15 text-ember-700 dark:text-ember-100 grid place-items-center font-bold shrink-0"
                    >
                      {customerInitial(customer.name, customer.phone)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <Link
                        href={`/dashboard/customers/${customer._id}`}
                        className="block truncate font-medium text-stone-900 dark:text-stone-100"
                      >
                        {customer.name || "بدون نام"}
                      </Link>
                      <span
                        dir="ltr"
                        className="block text-xs text-stone-500 dark:text-stone-400 text-right"
                      >
                        {customer.phone || "—"}
                      </span>
                    </span>
                    <span className="flex flex-col items-end gap-1 shrink-0">
                      <DebtBadge customer={customer} />
                      {archivedView && (
                        <Badge tone="neutral">بایگانی‌شده</Badge>
                      )}
                    </span>
                  </div>
                  <p className="text-xs text-stone-500 dark:text-stone-400">
                    {ordersCountLabel(customer.stats.ordersCount)}
                    {customer.stats.totalSpent > 0
                      ? ` · جمع خرید ${formatPrice(customer.stats.totalSpent)}`
                      : ""}
                    {customer.stats.lastOrderAt
                      ? ` · آخرین سفارش ${formatFaDateTime(customer.stats.lastOrderAt, { monthName: true, dateOnly: true })}`
                      : ""}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {archivedView ? (
                      canManage ? (
                        <Button
                          type="button"
                          size="sm"
                          className="gap-1.5 min-h-11"
                          disabled={restoringId === customer._id}
                          onClick={() => restoreCustomer(customer)}
                        >
                          <RotateCcw size={16} />
                          {restoringId === customer._id
                            ? "لطفا صبر کنید..."
                            : "بازگردانی"}
                        </Button>
                      ) : (
                        <span className="text-xs text-stone-500 dark:text-stone-400">
                          این مشتری بایگانی‌شده است.
                        </span>
                      )
                    ) : (
                    <Link
                      href={`/dashboard/customers/${customer._id}`}
                      className="inline-flex items-center gap-1.5 min-h-11 px-3 py-2 rounded-xl bg-ember-500 text-white text-sm hover:bg-ember-600 transition motion-reduce:transition-none active:scale-[0.98] motion-reduce:active:scale-100"
                    >
                      <Eye size={16} />
                      پروفایل، سفارش‌ها و بدهی
                    </Link>
                    )}
                    {tel && (
                      <a
                        href={tel}
                        aria-label={`تماس با ${customer.name || customer.phone}`}
                        className="inline-flex items-center justify-center w-9 h-9 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-stone-600 dark:text-stone-300 hover:border-ember-500 transition motion-reduce:transition-none active:scale-[0.97] motion-reduce:active:scale-100"
                      >
                        <Phone size={18} />
                      </a>
                    )}
                    {whatsapp && (
                      <a
                        href={whatsapp}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={`پیام واتس‌اپ به ${customer.name || customer.phone}`}
                        className="inline-flex items-center justify-center w-9 h-9 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-green-600 dark:text-green-400 hover:border-ember-500 transition motion-reduce:transition-none active:scale-[0.97] motion-reduce:active:scale-100"
                      >
                        <MessageCircle size={18} />
                      </a>
                    )}
                    {canManage && !archivedView && (
                      <button
                        type="button"
                        className="inline-flex items-center gap-1.5 min-h-11 px-3 py-2 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-red-600 dark:text-red-400 hover:bg-red-500/10 transition motion-reduce:transition-none cursor-pointer active:scale-[0.97] motion-reduce:active:scale-100"
                        onClick={() => setArchiveTarget(customer)}
                        aria-label={`بایگانی ${customer.name || customer.phone || "مشتری"}`}
                      >
                        <Archive size={16} />
                        بایگانی مشتری
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {view.state === "ready" && items.length === 0 && (
            <div className="flex flex-col items-center gap-3 py-10 text-center">
              <span className="w-12 h-12 rounded-xl bg-ember-100 dark:bg-ember-500/15 text-ember-700 dark:text-ember-100 grid place-items-center">
                <Users size={22} />
              </span>
              <div className="space-y-1">
                <p className="text-sm font-medium text-stone-800 dark:text-stone-100">
                  {archivedView && !search
                    ? "مشتری بایگانی‌شده‌ای وجود ندارد"
                    : !search && !hasDebt && !archivedView
                      ? "هنوز مشتری ثبت نشده"
                      : hasDebt && !search
                        ? "بدهی بازی وجود ندارد"
                        : "مشتری‌ای با این جستجو پیدا نشد"}
                </p>
                <p className="text-xs text-stone-500 dark:text-stone-400">
                  {archivedView && !search
                    ? "مشتری بایگانی‌شده‌ای در این فروشگاه نیست."
                    : !search && !hasDebt && !archivedView
                      ? "با ثبت اولین مشتری، سفارش‌ها و بدهی‌هایش اینجا جمع می‌شود."
                      : hasDebt && !search
                        ? "همه مشتریان تسویه‌اند."
                        : "نام یا شماره دیگری را امتحان کنید."}
                </p>
              </div>
              {!search && !hasDebt && !archivedView && canManage ? (
                <Button
                  type="button"
                  size="sm"
                  className="gap-2 min-h-11"
                  onClick={() => setCreateOpen(true)}
                >
                  <Plus size={18} />
                  ثبت مشتری
                </Button>
              ) : hasFilters ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={clearFilters}
                >
                  پاک کردن فیلترها
                </Button>
              ) : null}
            </div>
          )}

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
