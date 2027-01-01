"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import {
  Archive,
  ArrowRight,
  CalendarDays,
  CreditCard,
  Gift,
  MessageCircle,
  MessageSquare,
  Pencil,
  Phone,
  ShoppingCart,
  StickyNote,
  Wallet,
  type LucideProps,
} from "lucide-react";
import type { ForwardRefExoticComponent, RefAttributes } from "react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { deleteCustomer, getCustomer } from "@/store/customer/action";
import { clearCurrent } from "@/store/customer/customerSlice";
import {
  COMPLAINTS_SEARCH_STORAGE_KEY,
  CUSTOMER_TABS,
  classifyCustomerDetailResult,
  customerDetailErrorMessage,
  customerTabLabel,
  customerTabLink,
  toCustomerTab,
  type CustomerDetailState,
  type CustomerTab,
} from "@/features/customer/detail";
import { preferenceEntries } from "@/features/customer/preferences";
import {
  customerInitial,
  customerTelHref,
  customerWhatsappHref,
  marketingOptOutLabel,
  ordersCountLabel,
} from "@/features/customer/display";
import {
  CustomerDebtsTab,
  CustomerOrdersTab,
} from "@/features/customer/CustomerHistoryTabs";
import { canUseCapability } from "@/features/employee/capabilities";
import { formatFaDateTime } from "@/features/order/constants";
import { formatNumber, formatPrice } from "@/libs/price";
import { normalizeIranPhone } from "@/libs/phone";
import { CustomerForm } from "@/features/customer/forms/CustomerForm";
import { CustomerNotesForm } from "@/features/customer/forms/CustomerNotesForm";
import { PointsPanel } from "@/features/loyalty/PointsPanel";
import { notifySuccess, notifyError } from "@/libs/toast";
import ConfirmDialog from "@/components/ConfirmDialog";
import Modal from "@/components/Modal";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { ErrorState } from "@/components/ErrorState";

type TabIcon = ForwardRefExoticComponent<
  Omit<LucideProps, "ref"> & RefAttributes<SVGSVGElement>
>;

const TAB_ICONS: Record<CustomerTab, TabIcon> = {
  orders: ShoppingCart,
  debts: CreditCard,
  points: Gift,
  notes: StickyNote,
  complaints: MessageSquare,
};

export default function CustomerDetailPage() {
  const params = useParams();
  const id = Array.isArray(params.id) ? params.id[0] : (params.id as string);
  const router = useRouter();
  const searchParams = useSearchParams();
  // The tab lives in the URL so a refresh or a shared link keeps it.
  const tab = toCustomerTab(searchParams.get("tab"));

  const dispatch = useAppDispatch();
  const { current, pending } = useAppSelector((state) => state.customer);
  const user = useAppSelector((state) => state.user.user);
  const role = user?.role;
  const canManage = role === "user" || role === "admin";
  const canSettle = canUseCapability(user, "debts:write");

  // Local page machine (mirrors cash-registers/[id]/report): it starts at
  // `loading` because nothing has been requested yet. The shared slice's
  // `error` may still hold the list page's failure, so it is never consulted
  // here; only the outcome of the request this page dispatched decides.
  const [pageState, setPageState] = useState<CustomerDetailState>("loading");
  // The raw failure, not just its message: the shared ErrorState needs the
  // status to tell a 403 (permission denied) from a retryable error.
  const [loadError, setLoadError] = useState<unknown>(undefined);
  const [editOpen, setEditOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Only the latest request may paint the page: switching customers or
  // retrying bumps the sequence and an older answer is ignored.
  const requestSeq = useRef(0);

  const load = useCallback(() => {
    const seq = ++requestSeq.current;
    if (!id) {
      setPageState("not-found");
      return;
    }
    setPageState("loading");
    dispatch(getCustomer(id))
      .unwrap()
      .then(() => {
        if (requestSeq.current === seq) setPageState("ready");
      })
      .catch((err) => {
        if (requestSeq.current !== seq) return;
        setPageState(classifyCustomerDetailResult({ ok: false, error: err }));
        setLoadError(err);
      });
  }, [dispatch, id]);

  useEffect(() => {
    load();
    return () => {
      // Invalidate the in-flight answer and drop the row on the way out.
      requestSeq.current += 1;
      dispatch(clearCurrent());
    };
  }, [load, dispatch]);

  const selectTab = (next: CustomerTab) => {
    router.replace(`/dashboard/customers/${id}?tab=${next}`);
  };

  // Archiving is the soft DELETE; a customer with open debt answers 409 and
  // the server's message is surfaced by notifyError.
  const archiveCustomer = () => {
    if (!current) return;
    dispatch(deleteCustomer(current._id))
      .unwrap()
      .then((res) => {
        notifySuccess(res.message, "مشتری بایگانی شد");
        router.push("/dashboard/customers");
      })
      .catch((err) => notifyError(err, "بایگانی مشتری انجام نشد"))
      .finally(() => setConfirmDelete(false));
  };

  const preferences = preferenceEntries(current?.preferences);

  return (
    <>
      <Modal
        isOpen={editOpen}
        onClose={() => setEditOpen(false)}
        title="ویرایش مشتری"
        maxWidth="max-w-md"
        mobileSheet
      >
        {current && (
          <div className="max-h-[calc(92dvh-9rem)] sm:max-h-[calc(90vh-9rem)] overflow-y-auto">
            <CustomerForm
              customer={current}
              onDone={() => {
                setEditOpen(false);
                load();
              }}
            />
          </div>
        )}
      </Modal>
      <ConfirmDialog
        isOpen={confirmDelete}
        title="بایگانی مشتری"
        description={`«${current?.name ?? ""}» بایگانی شود؟ بایگانی، مشتری را حذف نمی‌کند؛ سفارش‌ها و بدهی‌های قبلی حفظ می‌شوند و مشتری از فهرست فعال‌ها خارج می‌شود.`}
        confirmText="بله، بایگانی کن"
        cancelText="لغو"
        pending={pending}
        onConfirm={archiveCustomer}
        onCancel={() => setConfirmDelete(false)}
      />

      <div className="space-y-6">
        <Link
          href="/dashboard/customers"
          className="inline-flex items-center gap-2 text-sm text-stone-500 dark:text-stone-400 hover:text-ember-600 dark:hover:text-ember-200 transition motion-reduce:transition-none"
        >
          <ArrowRight size={16} />
          بازگشت به مشتریان
        </Link>

        {pageState === "loading" && (
          <Card>
            <p className="text-center text-stone-500 dark:text-stone-400">
              در حال دریافت...
            </p>
          </Card>
        )}

        {pageState === "error" && (
          <Card>
            <ErrorState
              error={loadError}
              message={customerDetailErrorMessage(loadError)}
              onRetry={load}
            />
          </Card>
        )}

        {pageState === "not-found" && (
          <Card>
            <div className="text-center space-y-3 py-4">
              <p className="text-stone-600 dark:text-stone-300">
                مشتری پیدا نشد یا حذف شده است.
              </p>
              <Link
                href="/dashboard/customers"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-800 dark:text-stone-100 hover:border-ember-500 transition motion-reduce:transition-none"
              >
                بازگشت به فهرست مشتریان
              </Link>
            </div>
          </Card>
        )}

        {pageState === "ready" && current && (
          <>
            {/* Profile */}
            <Card>
              <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                <div className="min-w-0 space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="w-11 h-11 rounded-xl bg-ember-100 dark:bg-ember-500/15 text-ember-700 dark:text-ember-100 grid place-items-center font-bold shrink-0"
                    >
                      {customerInitial(current.name, current.phone)}
                    </span>
                    <h1 className="min-w-0 truncate text-xl font-bold text-stone-900 dark:text-stone-100">
                      {current.name || "بدون نام"}
                    </h1>
                    {current.stats.debtBalance > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300 px-3 py-1 text-xs font-medium">
                        <Wallet size={14} />
                        {formatPrice(current.stats.debtBalance)}
                      </span>
                    )}
                  </div>

                  <p className="flex items-center gap-2 text-sm text-stone-600 dark:text-stone-300">
                    <Phone
                      size={16}
                      className="shrink-0 text-stone-400 dark:text-stone-500"
                    />
                    <span dir="ltr" className="font-mono">
                      {current.phone || "—"}
                    </span>
                  </p>

                  {(customerTelHref(current.phone) ||
                    customerWhatsappHref(current.phone)) && (
                    <div className="flex flex-wrap gap-2">
                      {customerTelHref(current.phone) && (
                        <a
                          href={customerTelHref(current.phone) ?? undefined}
                          className="inline-flex items-center gap-2 min-h-9 px-3 py-2 rounded-xl bg-ember-500 text-white text-sm hover:bg-ember-600 transition motion-reduce:transition-none active:scale-[0.98] motion-reduce:active:scale-100"
                        >
                          <Phone size={16} />
                          تماس
                        </a>
                      )}
                      {customerWhatsappHref(current.phone) && (
                        <a
                          href={customerWhatsappHref(current.phone) ?? undefined}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-2 min-h-9 px-3 py-2 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-700 dark:text-stone-200 hover:border-ember-500 transition motion-reduce:transition-none active:scale-[0.98] motion-reduce:active:scale-100"
                        >
                          <MessageCircle size={16} />
                          پیام در واتس‌اپ
                        </a>
                      )}
                    </div>
                  )}

                  <p className="flex items-center gap-2 text-xs text-stone-500 dark:text-stone-400">
                    <CalendarDays
                      size={14}
                      className="shrink-0 text-stone-400 dark:text-stone-500"
                    />
                    عضویت از{" "}
                    {formatFaDateTime(current.createdAt, {
                      monthName: true,
                      dateOnly: true,
                    })}
                  </p>

                  <div className="min-w-0">
                    <p className="text-xs text-stone-500 dark:text-stone-400">
                      یادداشت
                    </p>
                    <p className="mt-1 whitespace-pre-line break-words text-sm text-stone-600 dark:text-stone-300">
                      {current.notes || "یادداشتی ثبت نشده"}
                    </p>
                  </div>

                  <p className="text-sm text-stone-600 dark:text-stone-300">
                    <span className="font-medium">
                      {marketingOptOutLabel(current.marketingOptOut)}
                    </span>
                  </p>

                  {preferences.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {preferences.map((entry) => (
                        <span
                          key={entry.key}
                          className="inline-flex max-w-full items-center gap-1 rounded-full bg-stone-100 dark:bg-white/10 px-3 py-1 text-xs text-stone-700 dark:text-stone-200"
                        >
                          <span className="font-medium">{entry.key}:</span>
                          <span dir="auto" className="truncate">
                            {entry.value}
                          </span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {canManage && (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="gap-2"
                      onClick={() => setEditOpen(true)}
                    >
                      <Pencil size={16} />
                      ویرایش
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      className="gap-2"
                      onClick={() => setConfirmDelete(true)}
                    >
                      <Archive size={16} />
                      بایگانی
                    </Button>
                  </div>
                )}
              </div>
            </Card>

            {/* One-glance stats — the numbers that used to need three pages. */}
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Card padded={false} className="p-4 min-w-0">
                <p className="text-xs text-stone-500 dark:text-stone-400 truncate">
                  سفارش‌ها
                </p>
                <p className="mt-1 text-lg font-bold text-stone-900 dark:text-stone-100">
                  {ordersCountLabel(current.stats.ordersCount)}
                </p>
              </Card>
              <Card padded={false} className="p-4 min-w-0">
                <p className="text-xs text-stone-500 dark:text-stone-400 truncate">
                  جمع خرید
                </p>
                <p className="mt-1 text-lg font-bold text-stone-900 dark:text-stone-100 break-words">
                  {formatPrice(current.stats.totalSpent)}
                </p>
              </Card>
              <Card padded={false} className="p-4 min-w-0">
                <p className="text-xs text-stone-500 dark:text-stone-400 truncate">
                  مانده بدهی
                </p>
                <p
                  className={`mt-1 text-lg font-bold break-words ${
                    current.stats.debtBalance > 0
                      ? "text-red-600 dark:text-red-400"
                      : "text-green-600 dark:text-green-400"
                  }`}
                >
                  {current.stats.debtBalance > 0
                    ? formatPrice(current.stats.debtBalance)
                    : "بدون بدهی"}
                </p>
              </Card>
              <Card padded={false} className="p-4 min-w-0">
                <p className="text-xs text-stone-500 dark:text-stone-400 truncate">
                  آخرین سفارش
                </p>
                <p className="mt-1 text-lg font-bold text-stone-900 dark:text-stone-100">
                  {current.stats.lastOrderAt
                    ? formatFaDateTime(current.stats.lastOrderAt, {
                        monthName: true,
                        dateOnly: true,
                      })
                    : "—"}
                </p>
              </Card>
            </div>

            {/* Tabs */}
            <div
              role="tablist"
              aria-label="بخش‌های مشتری"
              className="flex flex-wrap gap-2"
            >
              {CUSTOMER_TABS.map((t) => {
                const Icon = TAB_ICONS[t];
                return (
                  <button
                    key={t}
                    type="button"
                    role="tab"
                    aria-selected={tab === t}
                    onClick={() => selectTab(t)}
                    className={`inline-flex items-center gap-2 px-4 py-2 text-sm rounded-xl transition motion-reduce:transition-none cursor-pointer ${
                      tab === t
                        ? "bg-ember-500 text-white"
                        : "border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-stone-600 dark:text-stone-300 hover:border-ember-500"
                    }`}
                  >
                    <Icon size={16} />
                    {customerTabLabel(t)}
                    {t === "debts" && current.stats.openDebtsCount > 0 && (
                      <span
                        className={
                          tab === t
                            ? "inline-flex items-center rounded-full bg-white/20 text-white px-2 py-0.5 text-xs font-medium"
                            : "inline-flex items-center rounded-full bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300 px-2 py-0.5 text-xs font-medium"
                        }
                      >
                        {formatNumber(current.stats.openDebtsCount)} بدهی باز
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Panel */}
            <div role="tabpanel">
              {tab === "notes" ? (
                <Card>
                  <h2 className="text-lg font-semibold text-stone-900 dark:text-stone-100">
                    یادداشت و تنظیمات مشتری
                  </h2>
                  <p className="mt-1 mb-4 text-sm text-stone-500 dark:text-stone-400">
                    این بخش روی پروفایل همین مشتری ذخیره می‌شود.
                  </p>
                  {canManage ? (
                    <CustomerNotesForm customer={current} onSaved={load} />
                  ) : (
                    <p className="text-sm text-stone-500 dark:text-stone-400">
                      دسترسی شما فقط مشاهده است؛ ویرایش مشتری فقط برای مدیر
                      کسب‌وکار فعال است.
                    </p>
                  )}
                </Card>
              ) : tab === "points" ? (
                <PointsPanel customerId={current._id} />
              ) : tab === "orders" ? (
                <CustomerOrdersTab
                  key={`orders-${current._id}`}
                  customerId={current._id}
                />
              ) : tab === "debts" ? (
                <CustomerDebtsTab
                  key={`debts-${current._id}`}
                  customerId={current._id}
                  canSettle={canSettle}
                  onSettled={load}
                />
              ) : (
                <RelatedTabCard tab={tab} phone={current.phone} />
              )}
            </div>
          </>
        )}
      </div>
    </>
  );
}

/**
 * The complaints tab — the one history with no by-customer endpoint. It is a
 * single click to the complaints page pre-filtered by this customer's phone,
 * handed over through session storage (never the URL); the complaints page
 * reads + removes the key once as its initial search. Orders and debts
 * render inline.
 */
function RelatedTabCard({
  tab,
  phone,
}: {
  tab: Extract<CustomerTab, "complaints">;
  phone: string;
}) {
  const link = customerTabLink(tab, phone);
  const Icon = TAB_ICONS[tab];

  return (
    <Card>
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="w-10 h-10 rounded-xl bg-ember-100 dark:bg-ember-500/15 text-ember-700 dark:text-ember-100 grid place-items-center shrink-0"
        >
          <Icon size={20} />
        </span>
        <div className="min-w-0 flex-1 space-y-2">
          <h2 className="text-lg font-semibold text-stone-900 dark:text-stone-100">
            {link.title}
          </h2>
          <p className="text-sm leading-relaxed text-stone-600 dark:text-stone-300">
            {link.description}
          </p>
          <p className="text-xs text-stone-500 dark:text-stone-400">
            شماره مشتری برای جستجو:{" "}
            <span dir="ltr" className="font-mono">
              {phone || "—"}
            </span>
          </p>
          <Link
            href={link.href}
            onClick={() => {
              // Stash the normalized phone for the complaints page's first
              // paint; the number itself never enters the URL.
              try {
                if (phone.trim()) {
                  window.sessionStorage.setItem(
                    COMPLAINTS_SEARCH_STORAGE_KEY,
                    normalizeIranPhone(phone),
                  );
                }
              } catch {
                // Storage unavailable (private mode): land unfiltered.
              }
            }}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-800 dark:text-stone-100 hover:border-ember-500 transition motion-reduce:transition-none active:scale-[0.98] motion-reduce:active:scale-100"
          >
            <Icon size={16} />
            مشاهده شکایت‌ها
          </Link>
        </div>
      </div>
    </Card>
  );
}
