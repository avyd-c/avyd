// app/settings/notifications/page.tsx
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Bell,
  BellOff,
  Mail,
  MessageSquare,
  RefreshCw,
  Smartphone,
} from "lucide-react";
import ConfirmDialog from "@/components/ConfirmDialog";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { formatFaDateTime } from "@/features/order/constants";
import { writePushIntent } from "@/features/push/intent";
import {
  isPushPermissionBlocked,
  isSubscriptionGoneError,
  permissionToUiState,
  readPushPermission,
  type PushPermission,
} from "@/features/push/status";
import { toSubscribeBody } from "@/features/push/subscribe-body";
import { urlBase64ToUint8Array } from "@/features/push/vapid";
import { getApiMessage } from "@/libs/api-errors";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { getVapidKey, subscribePush, unsubscribePush } from "@/store/push/action";

const comingSoonItems = [
  "ایمیل",
  "پیامک",
  "سفارش جدید",
  "پیام جدید از مشتری",
  "به‌روزرسانی سیستم",
];

type FailedAction = "subscribe" | "unsubscribe";

export default function NotificationsPage() {
  const dispatch = useAppDispatch();
  const {
    vapidKey,
    vapidPending,
    subscriptionId,
    endpoint,
    subscribed,
    userAgent,
    subscribedAt,
    subscribePending,
    unsubscribePending,
    error,
  } = useAppSelector((s) => s.push);

  // `null` until mounted: reading `Notification.permission` during render would
  // differ between the server and the client and flash a wrong "خاموش".
  const [permission, setPermission] = useState<PushPermission | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [failedAction, setFailedAction] = useState<FailedAction | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [browserEndpoint, setBrowserEndpoint] = useState<string | null>(null);
  const [deviceUserAgent, setDeviceUserAgent] = useState<string | null>(null);
  // A click is a task, but the first await is not: a fast double click would
  // otherwise start two subscriptions before `busy` re-renders the button.
  const busyRef = useRef(false);

  useEffect(() => {
    const current = readPushPermission();
    setPermission(current);
    setDeviceUserAgent(
      typeof navigator === "undefined" ? null : navigator.userAgent
    );
    // Nothing to inspect when the browser cannot do push at all.
    if (current === "denied" || current === "unsupported") return;

    let cancelled = false;
    (async () => {
      if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
        return;
      }
      const registration = await navigator.serviceWorker.ready;
      const existing = await registration.pushManager.getSubscription();
      if (!cancelled) setBrowserEndpoint(existing?.endpoint ?? null);
    })().catch(() => {
      // Inspection is best-effort: the stored endpoint is the fallback.
    });

    return () => {
      cancelled = true;
    };
  }, []);

  const pending = busy || subscribePending || unsubscribePending;
  const supported = permission !== "unsupported";
  const hasSubscription = subscribed && Boolean(subscriptionId);
  const on =
    permission !== null &&
    permissionToUiState(permission, hasSubscription) === "on";
  const blocked = permission !== null && isPushPermissionBlocked(permission);
  const shownError = localError ?? error;

  const enable = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setLocalError(null);
    setFailedAction(null);

    try {
      if (typeof window === "undefined" || !("Notification" in window)) return;
      const granted = await Notification.requestPermission();
      setPermission(granted);
      if (granted !== "granted") {
        // Denied is the browser's answer, not an app error: no toast, no API call.
        return;
      }

      // Explicit enable: the registrar may sync this device again after a reload.
      writePushIntent("enabled");

      if (!("serviceWorker" in navigator) || !vapidKey) {
        setLocalError("اعلان‌ها روی این سرور پیکربندی نشده‌اند.");
        setFailedAction("subscribe");
        return;
      }

      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidKey),
      });
      setBrowserEndpoint(subscription.endpoint);

      const body = toSubscribeBody(subscription, navigator.userAgent);
      if (!body) {
        setLocalError("اطلاعات اشتراک مرورگر ناقص است؛ دوباره تلاش کنید.");
        setFailedAction("subscribe");
        return;
      }

      await dispatch(subscribePush(body)).unwrap();
    } catch (err) {
      setLocalError(getApiMessage(err, "فعال‌سازی اعلان‌ها ناموفق بود."));
      setFailedAction("subscribe");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [dispatch, vapidKey]);

  const disable = useCallback(async () => {
    if (!subscriptionId || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setLocalError(null);
    setFailedAction(null);

    try {
      await dispatch(unsubscribePush({ id: subscriptionId })).unwrap();
      // Only after the server row is gone: a failed DELETE must leave the
      // device free to retry, and a "disabled" intent with an active row would
      // silently keep receiving pushes.
      writePushIntent("disabled");
    } catch (err) {
      // A 404 means the row is already gone: the slice has turned the card off,
      // so there is nothing to retry. Still record the intent, or the next
      // reload would upsert a fresh row behind the owner's back.
      if (isSubscriptionGoneError(err)) {
        writePushIntent("disabled");
        return;
      }
      // The slice keeps the subscription, so the card stays "on" and the retry
      // below repeats exactly this request.
      setLocalError(getApiMessage(err, "غیرفعال‌سازی اعلان‌ها ناموفق بود."));
      setFailedAction("unsubscribe");
    } finally {
      busyRef.current = false;
      setBusy(false);
      setConfirmOpen(false);
    }
  }, [dispatch, subscriptionId]);

  // One retry for every failure the card can show: repeat the failed request,
  // refetch a missing key, or redo the enable flow for a background sync error.
  const retry = () => {
    if (failedAction === "unsubscribe") {
      void disable();
    } else if (!vapidKey) {
      void dispatch(getVapidKey());
    } else {
      void enable();
    }
  };

  return (
    <div className="space-y-6">
      <ConfirmDialog
        isOpen={confirmOpen}
        title="غیرفعال‌سازی اعلان‌ها"
        description="با غیرفعال‌سازی، اعلان سفارش‌های جدید روی این دستگاه ارسال نمی‌شود. هر زمان بخواهید می‌توانید دوباره فعال کنید."
        confirmText="غیرفعال کن"
        pending={pending}
        tone="default"
        onConfirm={disable}
        onCancel={() => {
          if (!pending) setConfirmOpen(false);
        }}
      />

      {/* هدر */}
      <div>
        <h1 className="text-2xl font-bold text-stone-900 dark:text-white">
          اعلان‌ها
        </h1>
        <p className="text-stone-500 dark:text-stone-400">
          تنظیم کنید که چه اعلان‌هایی و از چه طریقی دریافت کنید.
        </p>
      </div>

      {/* اعلان مرورگر — کنترل واقعی */}
      <div className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-4 md:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold flex items-center gap-2 text-stone-900 dark:text-stone-100">
            <Bell className="w-5 h-5 text-ember-600 dark:text-ember-200" /> اعلان
            مرورگر
          </h2>
          <span role="status" aria-live="polite">
            <Badge tone={on ? "success" : "neutral"}>
              {permission === null
                ? "در حال بررسی..."
                : !supported
                  ? "پشتیبانی نمی‌شود"
                  : on
                    ? "فعال"
                    : "خاموش"}
            </Badge>
          </span>
        </div>

        {!supported ? (
          <p className="text-sm text-stone-500 dark:text-stone-400">
            مرورگر شما از اعلان‌های Web Push پشتیبانی نمی‌کند.
          </p>
        ) : (
          <>
            <p className="text-sm text-stone-500 dark:text-stone-400">
              با فعال بودن اعلان‌ها، سفارش‌های جدید روی این دستگاه اطلاع داده
              می‌شوند.
            </p>

            {blocked && (
              <p className="text-sm text-amber-700 dark:text-amber-300">
                دسترسی اعلان در تنظیمات مرورگر مسدود شده است؛ برای فعال‌سازی، آن
                را در مرورگر مجاز کنید.
              </p>
            )}

            {hasSubscription && (
              <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
                <div className="min-w-0">
                  <dt className="text-stone-500 dark:text-stone-400">دستگاه</dt>
                  <dd className="text-stone-800 dark:text-stone-100">
                    <span dir="ltr" className="break-all">
                      {deviceUserAgent ?? userAgent ?? "—"}
                    </span>
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-stone-500 dark:text-stone-400">
                    نشانی اشتراک
                  </dt>
                  <dd className="text-stone-800 dark:text-stone-100">
                    <span dir="ltr" className="break-all">
                      {browserEndpoint ?? endpoint ?? "—"}
                    </span>
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-stone-500 dark:text-stone-400">
                    تاریخ فعال‌سازی
                  </dt>
                  <dd className="text-stone-800 dark:text-stone-100">
                    {subscribedAt ? formatFaDateTime(subscribedAt) : "—"}
                  </dd>
                </div>
              </dl>
            )}

            {shownError && (
              <div className="rounded-xl border border-red-200 dark:border-red-500/30 bg-red-50 dark:bg-red-500/10 p-3 space-y-2">
                <p className="text-sm text-red-600 dark:text-red-400">
                  {shownError}
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="gap-2"
                  onClick={retry}
                  disabled={pending || vapidPending}
                >
                  <RefreshCw size={14} />
                  تلاش مجدد
                </Button>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              {subscriptionId ? (
                <Button
                  type="button"
                  variant="outline"
                  className="gap-2"
                  onClick={() => setConfirmOpen(true)}
                  disabled={pending}
                >
                  <BellOff size={16} />
                  غیرفعال‌سازی اعلان‌ها
                </Button>
              ) : (
                <Button
                  type="button"
                  className="gap-2"
                  onClick={enable}
                  disabled={!vapidKey || pending || blocked}
                  title={
                    !vapidKey
                      ? "اعلان‌ها روی این سرور پیکربندی نشده‌اند"
                      : blocked
                        ? "دسترسی در تنظیمات مرورگر مسدود است"
                        : undefined
                  }
                >
                  <Bell size={16} />
                  {pending ? "لطفا صبر کنید..." : "فعال‌سازی اعلان‌ها"}
                </Button>
              )}
            </div>
          </>
        )}
      </div>

      {/* کانال‌ها و انواع اعلان — به‌زودی */}
      <div className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-4 md:p-6 space-y-4">
        <h2 className="text-lg font-semibold flex items-center gap-2 text-stone-900 dark:text-stone-100">
          <Smartphone className="w-5 h-5 text-stone-500 dark:text-stone-400" />{" "}
          روش‌ها و انواع اعلان
          <span className="text-xs font-medium px-2 py-1 rounded-full bg-stone-100 dark:bg-white/10 text-stone-500 dark:text-stone-400">
            به‌زودی
          </span>
        </h2>
        <ul className="space-y-3">
          {comingSoonItems.map((item) => (
            <li
              key={item}
              className="flex items-center justify-between gap-3 flex-wrap text-stone-700 dark:text-stone-200"
            >
              <span className="flex items-center gap-2">
                {item === "ایمیل" ? (
                  <Mail className="w-5 h-5 text-stone-500 dark:text-stone-400" />
                ) : item === "پیامک" ? (
                  <MessageSquare className="w-5 h-5 text-stone-500 dark:text-stone-400" />
                ) : (
                  <Bell className="w-4 h-4 text-stone-500 dark:text-stone-400" />
                )}
                {item}
              </span>
              <span className="text-xs font-medium px-2 py-1 rounded-full bg-stone-100 dark:bg-white/10 text-stone-500 dark:text-stone-400">
                به‌زودی
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
