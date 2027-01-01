"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Bell, BellOff, Eye, RefreshCw, Search, X } from "lucide-react";
import Pagination from "@/components/dashboard/Pagination";
import OrderDetailModal from "@/components/orders/OrderDetailModal";
import ManualOrderModal from "@/components/orders/ManualOrderModal";
import OfflineQueueBanner from "@/components/orders/OfflineQueueBanner";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { ErrorState } from "@/components/ErrorState";
import { orderStatusToTone, paginate } from "@/features/order/board";
import {
  formatFaDateTime,
  ORDER_STATUSES,
  orderStatusLabel,
  orderTypeLabel,
} from "@/features/order/constants";
import {
  deliverNotification,
  orderNotification,
  type NotifyCapabilities,
} from "@/features/order/notify";
import { useOrdersLive } from "@/features/order/use-orders-live";
import { getOrders, getOrdersSummary } from "@/store/order/action";
import { getCustomer } from "@/store/customer/action";
import { getCashRegisters } from "@/store/cashRegister/action";
import type { OrderFeedItemType } from "@/store/order/orderSlice";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { formatNumber, formatPrice } from "@/libs/price";
import { notifySuccess, notifyWarning } from "@/libs/toast";
import { getApiMessage } from "@/libs/api-errors";
import { canUseCapability } from "@/features/employee/capabilities";
import { isFeatureAllowed } from "@/store/subscription/format";
import PlanUpgradePrompt from "@/components/subscription/PlanUpgradePrompt";
import { subscribePush } from "@/store/push/action";
import { urlBase64ToUint8Array } from "@/features/push/vapid";
import { toSubscribeBody } from "@/features/push/subscribe-body";
import {
  readPushIntent,
  writePushIntent,
  type PushIntent,
} from "@/features/push/intent";
import {
  permissionToUiState,
  readPushPermission,
  type PushPermission,
} from "@/features/push/status";

const PAGE_SIZE = 10;

const STATUS_FILTERS: { value: string; label: string }[] = [
  { value: "", label: "همه وضعیت‌ها" },
  ...ORDER_STATUSES.map((s) => ({ value: s, label: orderStatusLabel(s) })),
];

const TYPE_FILTERS: { value: string; label: string }[] = [
  { value: "", label: "همه انواع" },
  { value: "dine_in", label: "حضوری" },
  { value: "takeaway", label: "بیرون‌بر" },
  { value: "delivery", label: "ارسال" },
];

const SUMMARY_KEYS = [
  "pending",
  "confirmed",
  "preparing",
  "ready",
  "served",
  "completed",
  "cancelled",
] as const;

/**
 * What this browser can do about notifications: the service worker when one
 * exists (the only path Android Chrome allows), and the constructor when the
 * API is exposed. The helper picks between them and swallows whatever either
 * throws, so nothing here can fail the feed poll that triggered it.
 */
function browserNotifyCapabilities(): NotifyCapabilities {
  const capabilities: NotifyCapabilities = {};

  if (typeof window !== "undefined" && "Notification" in window) {
    capabilities.Notification = (title, options) =>
      new window.Notification(title, options);
  }

  if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
    capabilities.serviceWorker = navigator.serviceWorker.ready.then(
      (registration) => ({
        showNotification: (title, options) =>
          registration.showNotification(title, options),
      })
    );
  }

  return capabilities;
}

export default function OrdersPage() {
  const dispatch = useAppDispatch();
  const { orders, ordersTotal, pending, summary } = useAppSelector(
    (s) => s.order
  );

  type PageState = "loading" | "ready" | "error";
  const {
    vapidKey,
    vapidPending,
    subscribed,
    subscriptionId,
    subscribePending,
  } = useAppSelector((s) => s.push);
  const registers = useAppSelector((s) => s.cashRegister.items);
  const user = useAppSelector((s) => s.user.user);
  const canWriteOrders = canUseCapability(user, "orders:write");
  const currentPlan = useAppSelector((s) => s.subscription.current);
  const ordersAllowed =
    currentPlan === null ||
    isFeatureAllowed(currentPlan.plan.limits, "orders");

  const searchParams = useSearchParams();
  const [status, setStatus] = useState("");
  const [type, setType] = useState("");
  // A customer profile lands here scoped by `?customerId=` — the board
  // fetches only that customer's orders (with a removable chip); the free
  // text search stays local and never enters the URL.
  const [customerId, setCustomerId] = useState<string | null>(
    () => searchParams.get("customerId"),
  );
  const [customerName, setCustomerName] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [permission, setPermission] = useState<PushPermission>("default");
  const [pushIntent, setPushIntent] = useState<PushIntent>("enabled");
  const [pageState, setPageState] = useState<PageState>("loading");
  // The raw rejection, not the slice's SerializedError: only the envelope
  // carries the 403 status the shared ErrorState needs.
  const [loadError, setLoadError] = useState<unknown>(undefined);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 400);
    return () => clearTimeout(timer);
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

  const ordersEmptyRef = useRef(true);
  ordersEmptyRef.current = orders.length === 0;

  const load = useCallback(() => {
    if (ordersEmptyRef.current) setPageState("loading");
    setLoadError(undefined);
    dispatch(
      getOrders({
        status: status || undefined,
        type: type || undefined,
        search: debouncedSearch || undefined,
        customerId: customerId ?? undefined,
        page,
        limit: PAGE_SIZE,
      })
    )
      .unwrap()
      .then(() => setPageState("ready"))
      .catch((err) => {
        setLoadError(err);
        if (ordersEmptyRef.current) setPageState("error");
      });
  }, [dispatch, status, type, debouncedSearch, customerId, page]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    dispatch(getOrdersSummary());
    // Register names are resolved client-side from the same list the POS
    // uses. An employee sees only their assigned registers here, which is
    // exactly the set their orders are scoped to.
    dispatch(getCashRegisters());
  }, [dispatch]);

  const registerNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const register of registers) {
      if (register._id) map.set(register._id, register.name ?? "");
    }
    return map;
  }, [registers]);

  useEffect(() => {
    setPermission(readPushPermission());
    setPushIntent(readPushIntent());
  }, []);

  /**
   * The badge reflects the real state: permission alone is not enough, the
   * server must also know this device's subscription id (the DELETE key).
   */
  const pushOn =
    permissionToUiState(permission, subscribed && Boolean(subscriptionId)) ===
    "on";
  const pushBlocked = permission === "denied";
  const pushBusy = vapidPending || subscribePending;

  // After a status change the board and its summary must refresh together — the
  // feed alone would leave the counters stale mid-interaction.
  const handleChanged = useCallback(() => {
    load();
    dispatch(getOrdersSummary());
  }, [dispatch, load]);

  /*
    Live board — a cheap feed poll instead of reloading the whole list on a
    timer. The feed only asks the list for a full reload when it reports a real
    change, and hands over the orders the board had never seen so they can be
    announced. It pauses itself on a hidden tab or a dead connection.
  */
  const handleNewOrders = useCallback(
    (incoming: OrderFeedItemType[]) => {
      for (const order of incoming) {
        const number = order.orderNumber;
        if (order.status === "pending") {
          notifySuccess(`سفارش جدید ثبت شد: ${number}`);
        } else {
          // The one way an order this board has never seen arrives already past
          // «در انتظار تایید» — it wants the same attention, said differently.
          notifyWarning(`سفارش جدید: ${number} (${orderStatusLabel(order.status)})`);
        }

        // Only ever after an explicit grant, and never against the owner's
        // persisted "disabled" choice — an unasked notification is a
        // permission prompt nobody consented to.
        if (permission === "granted" && pushIntent !== "disabled") {
          void deliverNotification(
            orderNotification(order),
            browserNotifyCapabilities()
          );
        }
      }
    },
    [permission, pushIntent]
  );

  useOrdersLive({ onRefetch: handleChanged, onNewOrders: handleNewOrders });

  /*
    The one place a subscription may be created: a click on the button is the
    user gesture the browser requires, and permission is only ever asked here —
    an unprompted permission dialog is one nobody consents to.

    The key is deliberately read from the store instead of refetched, so an
    unconfigured deployment (empty key) simply does nothing rather than
    registering an endpoint the backend would never deliver to.
  */
  const askPushPermission = useCallback(async () => {
    if (typeof window === "undefined" || !("Notification" in window)) return;
    const granted = await Notification.requestPermission();
    setPermission(granted);
    if (granted !== "granted") return;

    // The click is the owner's explicit intent: remember it so the registrar
    // keeps syncing after a reload instead of staying silent forever.
    writePushIntent("enabled");
    setPushIntent("enabled");

    try {
      if (!("serviceWorker" in navigator) || !vapidKey) return;
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidKey),
      });

      const body = toSubscribeBody(subscription, navigator.userAgent);
      if (!body) return;

      await dispatch(subscribePush(body)).unwrap();
    } catch {
      notifyWarning("فعال‌سازی اعلان‌ها ناموفق بود.");
    }
  }, [dispatch, vapidKey]);

  const { totalPages, safePage } = paginate(ordersTotal, page, PAGE_SIZE);

  useEffect(() => {
    if (page !== safePage) setPage(safePage);
  }, [page, safePage]);

  const summaryCards = useMemo(
    () =>
      SUMMARY_KEYS.map((key) => ({
        key,
        label: orderStatusLabel(key),
        value: summary?.byStatus?.[key] ?? 0,
      })),
    [summary]
  );

  return (
    <>
      <ManualOrderModal
        open={manualOpen && canWriteOrders}
        onClose={() => setManualOpen(false)}
        onCreated={() => {
          load();
          dispatch(getOrdersSummary());
        }}
      />
      <OrderDetailModal
        orderId={selectedId}
        onClose={() => setSelectedId(null)}
        onChanged={handleChanged}
      />

      <div className="space-y-6">
        <OfflineQueueBanner onReplayed={handleChanged} />

        <Card>
          <div className="flex flex-wrap gap-x-6 gap-y-3">
            {summaryCards.map((card) => (
              <div key={card.key} className="flex items-center gap-2">
                <Badge tone={orderStatusToTone(card.key)}>{card.label}</Badge>
                <span className="text-lg font-bold text-stone-900 dark:text-stone-100">
                  {formatNumber(card.value)}
                </span>
              </div>
            ))}
          </div>
        </Card>

        <Card>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
            <div className="min-w-0">
              <h1 className="text-lg font-bold text-stone-900 dark:text-stone-100">
                مدیریت سفارشات
              </h1>
              <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
                امروز: {formatNumber(summary?.today ?? 0)} سفارش
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {pushOn ? (
                <span className="inline-flex items-center gap-2 px-4 py-2 text-xs text-green-700 dark:text-green-300">
                  <Bell size={16} />
                  اعلان‌ها فعال است
                </span>
              ) : pushBlocked ? (
                <span
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs text-stone-500 dark:text-stone-400"
                  title="دسترسی اعلان در تنظیمات مرورگر مسدود شده است"
                >
                  <BellOff size={16} />
                  اعلان‌ها مسدود است
                </span>
              ) : permission !== "unsupported" ? (
                <button
                  type="button"
                  onClick={askPushPermission}
                  disabled={!vapidKey || pushBusy}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-700 dark:text-stone-300 hover:border-ember-500 transition motion-reduce:transition-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  aria-label="فعال‌سازی اعلان سفارش‌های جدید"
                  title={
                    vapidKey
                      ? "فعال‌سازی اعلان سفارش‌های جدید"
                      : "اعلان‌ها روی این سرور پیکربندی نشده‌اند"
                  }
                >
                  <Bell size={16} />
                  {pushBusy ? "در حال بررسی..." : "فعال‌سازی اعلان"}
                </button>
              ) : null}
              <button
                type="button"
                onClick={load}
                disabled={pending}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-700 dark:text-stone-300 hover:border-ember-500 transition motion-reduce:transition-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <RefreshCw size={16} className={pending ? "animate-spin" : ""} />
                بروزرسانی
              </button>
              {canWriteOrders && (
                <Button onClick={() => setManualOpen(true)}>
                  افزودن سفارش دستی
                </Button>
              )}
            </div>
          </div>

          {!ordersAllowed && (
            <PlanUpgradePrompt
              title="سفارش‌دهی در پلن فعلی شما فعال نیست"
              description="مشتریان نمی‌توانند سفارش ثبت کنند؛ برای فعال‌سازی امکان سفارش‌دهی پلن خود را ارتقا دهید."
            />
          )}

          <div className="flex flex-wrap gap-2 mb-4">
            <select
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
              className="w-full sm:w-44 py-2 px-3 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none text-sm text-stone-800 dark:text-stone-100"
              aria-label="فیلتر وضعیت"
            >
              {STATUS_FILTERS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <select
              value={type}
              onChange={(e) => {
                setType(e.target.value);
                setPage(1);
              }}
              className="w-full sm:w-40 py-2 px-3 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none text-sm text-stone-800 dark:text-stone-100"
              aria-label="فیلتر نوع سفارش"
            >
              {TYPE_FILTERS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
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
            {customerId && (
              <span className="inline-flex items-center gap-2 min-h-11 px-3 py-1.5 rounded-xl bg-ember-100 dark:bg-ember-500/15 text-ember-700 dark:text-ember-100 text-sm">
                {customerName ?? "فقط سفارش‌های این مشتری"}
                <button
                  type="button"
                  onClick={() => {
                    setCustomerId(null);
                    setCustomerName(null);
                    setPage(1);
                  }}
                  aria-label="حذف فیلتر مشتری"
                  className="inline-flex items-center justify-center w-9 h-9 rounded-md hover:bg-ember-500/10 transition motion-reduce:transition-none cursor-pointer"
                >
                  <X size={14} />
                </button>
              </span>
            )}
          </div>

          {pageState === "error" && (
            <ErrorState
              error={loadError}
              message={getApiMessage(loadError, "دریافت سفارش‌ها انجام نشد")}
              onRetry={load}
            />
          )}

          {pageState !== "error" && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-right">
              <thead className="text-xs uppercase text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-white/10">
                <tr>
                  <th className="px-4 py-3">شماره سفارش</th>
                  <th className="px-4 py-3">مشتری</th>
                  <th className="px-4 py-3">صندوق</th>
                  <th className="px-4 py-3 text-center">نوع</th>
                  <th className="px-4 py-3 text-center">مبلغ</th>
                  <th className="px-4 py-3 text-center">وضعیت</th>
                  <th className="px-4 py-3 text-center">زمان</th>
                  <th className="px-4 py-3 text-center">اکشن</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((order) => (
                  <tr
                    key={order.id}
                    className="border-b border-stone-100 dark:border-white/5 hover:bg-stone-50 dark:hover:bg-white/5 transition-colors motion-reduce:transition-none"
                  >
                    <td className="px-4 py-3">
                      <span
                        dir="ltr"
                        className="block font-bold text-stone-900 dark:text-stone-100"
                      >
                        {order.orderNumber}
                      </span>
                      {order.table && (
                        <span className="block text-xs text-stone-500 dark:text-stone-400">
                          میز {order.table}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span className="block text-stone-900 dark:text-stone-100">
                        {order.customerName?.trim() || "—"}
                      </span>
                      {order.customerPhone && (
                        <span
                          dir="ltr"
                          className="block text-xs text-stone-500 dark:text-stone-400"
                        >
                          {order.customerPhone}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-stone-600 dark:text-stone-300 whitespace-nowrap">
                      {order.cashRegisterId
                        ? registerNameById.get(order.cashRegisterId) || "—"
                        : "—"}
                    </td>
                    <td className="px-4 py-3 text-center text-stone-600 dark:text-stone-300">
                      {orderTypeLabel(order.type)}
                    </td>
                    <td className="px-4 py-3 text-center font-semibold text-stone-900 dark:text-stone-100 whitespace-nowrap">
                      {formatPrice(order.total)}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <Badge tone={orderStatusToTone(order.status)}>
                        {orderStatusLabel(order.status)}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-center text-xs text-stone-500 dark:text-stone-400 whitespace-nowrap">
                      {formatFaDateTime(order.createdAt)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-center">
                        <button
                          type="button"
                          onClick={() => setSelectedId(order.id)}
                          className="p-2 rounded-lg hover:bg-ember-500/10 text-ember-600 dark:text-ember-200 transition motion-reduce:transition-none cursor-pointer"
                          aria-label="مشاهده جزئیات سفارش"
                          title="جزئیات"
                        >
                          <Eye size={18} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}

                {orders.length === 0 && (
                  <tr>
                    <td
                      colSpan={8}
                      className="text-center py-6 text-stone-500 dark:text-stone-400"
                    >
                      {pageState === "loading" ? "در حال دریافت..." : "سفارشی پیدا نشد"}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>

            <Pagination
              currentPage={page}
              totalPages={totalPages}
              onPageChange={setPage}
            />
          </div>
          )}
        </Card>
      </div>
    </>
  );
}
