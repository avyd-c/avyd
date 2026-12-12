"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import Link from "next/link";
import { AlertTriangle, Printer, RefreshCw, WifiOff, XCircle } from "lucide-react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { DEFAULT_MENU_THEME } from "@/features/menu/themes";
import type { MenuThemeId } from "@/features/menu/themes";
import {
  formatDateTimeFor,
  formatRecordedAtFor,
  formatRelativeFor,
  orderStatusLabelFor,
  orderTypeLabelFor,
} from "@/features/order/constants";
import {
  POLL_RECHECK_MS,
  TRACK_POLL_MS,
  backoffDelay,
  canPoll,
  isTerminalStatus,
} from "@/features/order/live-feed";
import {
  createCancelOrderSchema,
  type CancelOrderValues,
} from "@/features/order/schemas";
import { OrderTimeline } from "@/features/order/order-timeline";
import { formatString } from "@/features/i18n/public-strings";
import {
  PublicStringsProvider,
  usePublicStrings,
} from "@/features/i18n/public-strings-context";
import { OrderThemeShell, orderThemeTokens } from "@/features/order/theme";
import { getOrderTheme } from "@/features/order/order-store";
import {
  trackLoadState,
  type TrackErrorKind,
} from "@/features/order/track-state";
import { cancelPublicOrder, trackPublicOrder } from "@/store/order/action";
import { clearTracked } from "@/store/order/orderSlice";
import { useAppDispatch, useAppSelector, useAppStore } from "@/store/hooks";
import { formatNumberFor, formatPriceFor } from "@/libs/price";
import { notifyError, notifySuccess } from "@/libs/toast";
import { applyFieldErrors } from "@/libs/api-errors";

/** A hidden tab and a disconnected browser are both reasons not to ask. */
function isPollable(): boolean {
  const visible =
    typeof document === "undefined" || document.visibilityState !== "hidden";
  const online = typeof navigator === "undefined" || navigator.onLine !== false;
  return canPoll(visible, online);
}

export default function OrderTrackPage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const dispatch = useAppDispatch();
  const store = useAppStore();
  const order = useAppSelector((s) => s.order.tracked);

  const rawId = params.id;
  const orderId = Array.isArray(rawId) ? rawId[0] : (rawId ?? "");
  const token = searchParams.get("token") ?? "";

  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading"
  );
  // Why the last full load failed. The three kinds are three different cards,
  // not one "not found" for everything.
  const [failure, setFailure] = useState<TrackErrorKind>("not-found");
  // A failed poll after the order was already on screen: the order stays and
  // only its data is marked stale.
  const [pollError, setPollError] = useState<TrackErrorKind | null>(null);
  // The order itself carries no theme, so it is read from this browser's
  // history — `null` for an order placed elsewhere, hence the fallback.
  const [theme, setTheme] = useState(DEFAULT_MENU_THEME);
  // When this browser last received a fresh status, as an ISO string; formatted
  // in the order's language at render time.
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);

  /*
    An order remembers the language it was placed in, so a tracking link opened
    from an English menu renders in English on a cold load too. Until the first
    poll resolves there is no order at all, and that first paint is Persian —
    unavoidable, since `lang` only arrives with the response.
  */
  const lang = order?.lang ?? "fa";

  const load = useCallback(
    async (options?: { quiet?: boolean }) => {
      if (!orderId || !token) {
        setFailure("not-found");
        setStatus("error");
        return;
      }
      // A retry from an error card goes back to the loader; a background poll
      // never hides the order it is refreshing.
      if (!options?.quiet) setStatus("loading");
      try {
        // Public route: `trackPublicOrder` rejects locally, so a bad link never
        // logs the visitor out.
        await dispatch(trackPublicOrder({ id: orderId, token })).unwrap();
        // Read after the order is known — `getOrderTheme` touches `window`.
        setTheme(getOrderTheme(orderId) ?? DEFAULT_MENU_THEME);
        setUpdatedAt(new Date().toISOString());
        setPollError(null);
        setStatus("ready");
      } catch (err) {
        const kind = trackLoadState({ ok: false, error: err });
        // A poll that fails mid-session must not throw the visitor off a page
        // they are still reading: the order stays, only the stale mark moves,
        // and the poller's backoff owns the retry.
        if (options?.quiet) {
          setPollError(kind);
          throw err;
        }
        setFailure(kind);
        setStatus("error");
      }
    },
    [dispatch, orderId, token]
  );

  const retry = useCallback(() => {
    void load();
  }, [load]);

  // Retrying a stale poll stays quiet: a second failure must keep the order.
  const retryPoll = useCallback(() => {
    void load({ quiet: true }).catch(() => {});
  }, [load]);

  useEffect(() => {
    void load();
  }, [load]);

  // `tracked` is a shared store slot, so it must not outlive this page —
  // otherwise the last visited order lingers for the next visitor.
  useEffect(
    () => () => {
      dispatch(clearTracked());
    },
    [dispatch]
  );

  /*
    Live status — a QR order flow needs no socket, but the poll is not allowed
    to be a dumb one: it stops once the order reaches a final state (there is
    nothing left to see), it stops while the tab is hidden or the network is
    down, and it stretches its wait after a failure instead of retrying hot. It
    resumes the moment the visitor comes back to the tab.
  */
  useEffect(() => {
    if (status !== "ready") return;

    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let failures = 0;
    // One tracking request at a time: a wake (online / tab visible) must not
    // open a second poll while the first is still awaiting, or two responses
    // could land out of order and the older one would win.
    let inFlight = false;

    const cancelTimer = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const schedule = (delay: number) => {
      cancelTimer();
      if (stopped) return;
      timer = setTimeout(() => void tick(), delay);
    };

    const tick = async () => {
      // The in-flight tick owns the next schedule; a second one would only
      // race it.
      if (stopped || inFlight) return;

      if (!isPollable()) {
        schedule(POLL_RECHECK_MS);
        return;
      }

      // Read the status from the store rather than the closure: the order may
      // have reached a final state since this effect last ran.
      if (isTerminalStatus(store.getState().order.tracked?.status)) return;

      inFlight = true;
      try {
        await load({ quiet: true });
        failures = 0;
      } catch {
        failures += 1;
        schedule(backoffDelay(TRACK_POLL_MS, failures));
        return;
      } finally {
        inFlight = false;
      }

      // The poll that saw the order reach a final state is the last one.
      if (isTerminalStatus(store.getState().order.tracked?.status)) return;

      schedule(TRACK_POLL_MS);
    };

    const wake = () => {
      if (stopped) return;
      // Losing the network is itself a reason to mark the order stale: the
      // poller pauses, so no failed request would ever say it.
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        setPollError("connection");
      }
      if (!isPollable()) {
        cancelTimer();
        return;
      }
      schedule(0);
    };

    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    window.addEventListener("offline", wake);

    schedule(TRACK_POLL_MS);

    return () => {
      stopped = true;
      cancelTimer();
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
      window.removeEventListener("offline", wake);
    };
  }, [status, load, store]);

  return (
    <OrderThemeShell theme={theme}>
      <PublicStringsProvider lang={lang}>
        <TrackContent
          status={status}
          token={token}
          theme={theme}
          updatedAt={updatedAt}
          failure={failure}
          pollError={pollError}
          onRetry={retry}
          onRetryPoll={retryPoll}
        />
      </PublicStringsProvider>
    </OrderThemeShell>
  );
}

function TrackContent({
  status,
  token,
  theme,
  updatedAt,
  failure,
  pollError,
  onRetry,
  onRetryPoll,
}: {
  status: "loading" | "ready" | "error";
  token: string;
  theme: MenuThemeId;
  updatedAt: string | null;
  failure: TrackErrorKind;
  pollError: TrackErrorKind | null;
  onRetry: () => void;
  onRetryPoll: () => void;
}) {
  const dispatch = useAppDispatch();
  const order = useAppSelector((s) => s.order.tracked);
  const { lang, dir, strings: s } = usePublicStrings();
  const [cancelling, setCancelling] = useState(false);
  // Cancelling is destructive, so the reason box is behind a deliberate click
  // rather than sitting open under the order the whole time.
  const [cancelOpen, setCancelOpen] = useState(false);

  // Rebuilt per language so the cancel box rejects with the visitor's wording.
  const cancelSchema = createCancelOrderSchema(s);

  const {
    register: registerCancel,
    handleSubmit: handleCancelSubmit,
    reset: resetCancel,
    setError: setCancelError,
    formState: { errors: cancelErrors, isSubmitting: cancelSubmitting },
  } = useForm<CancelOrderValues>({
    resolver: zodResolver(cancelSchema),
    mode: "onChange",
    defaultValues: { reason: "" },
  });

  const cancel = handleCancelSubmit(async (values) => {
    if (!order) return;
    setCancelling(true);
    try {
      const res = await dispatch(
        cancelPublicOrder({
          orderId: order.id,
          cancelToken: token,
          reason: values.reason.trim(),
        })
      ).unwrap();
      notifySuccess(
        (res as { message?: string })?.message,
        s.track_cancel_success_toast
      );
      resetCancel({ reason: "" });
      setCancelOpen(false);
    } catch (err) {
      applyFieldErrors(err, { setError: setCancelError });
      notifyError(err, s.track_cancel_failed_toast);
    } finally {
      setCancelling(false);
    }
  });

  const tokens = orderThemeTokens(theme);
  const canCancel =
    !!order && (order.status === "pending" || order.status === "confirmed");

  if (status === "loading") {
    return (
      <div
        dir={dir}
        className={`min-h-dvh flex items-center justify-center text-sm ${tokens.muted}`}
        aria-busy="true"
      >
        {s.track_loading}
      </div>
    );
  }

  if (status === "error" || !order) {
    /*
      Three failures, three cards. A wrong link is final (go home), a dead
      network and a server that is briefly down are both retryable and only
      differ in what they tell the visitor to check.
    */
    const Icon =
      failure === "not-found"
        ? XCircle
        : failure === "connection"
          ? WifiOff
          : AlertTriangle;
    const title =
      failure === "not-found"
        ? s.track_not_found_title
        : failure === "connection"
          ? s.track_error_connection_title
          : s.track_error_temporary_title;
    const body =
      failure === "not-found"
        ? s.track_not_found_body
        : failure === "connection"
          ? s.track_error_connection_body
          : s.track_error_temporary_body;

    return (
      <div
        dir={dir}
        className="min-h-dvh flex items-center justify-center p-4"
      >
        <div
          className={`w-full max-w-md rounded-2xl ${tokens.surface} border ${tokens.surfaceBorder} shadow-lg p-8 text-center space-y-4`}
        >
          <span
            className={`w-14 h-14 rounded-full ${tokens.errorSurface} ${tokens.error} flex items-center justify-center mx-auto`}
          >
            <Icon size={24} />
          </span>
          <h1 className={`text-xl font-bold ${tokens.heading}`}>{title}</h1>
          <p className={`text-sm ${tokens.muted}`}>{body}</p>
          {failure === "not-found" ? (
            <Link
              href="/"
              className={`inline-flex items-center justify-center px-5 py-2 rounded-xl ${tokens.accentSolid} text-sm transition`}
            >
              {s.common_back_home}
            </Link>
          ) : (
            <button
              type="button"
              onClick={onRetry}
              className={`inline-flex items-center justify-center gap-2 px-5 py-2 rounded-xl ${tokens.accentSolid} text-sm transition cursor-pointer`}
            >
              <RefreshCw size={16} />
              {s.common_retry}
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      dir={dir}
      className="min-h-dvh pb-10 max-w-2xl mx-auto px-4 pt-8 space-y-6"
    >
      <header className="text-center space-y-2">
        <p className={`text-sm ${tokens.muted}`}>{s.orders_number_label}</p>
        <p dir="ltr" className={`text-3xl font-extrabold ${tokens.accent}`}>
          {order.orderNumber}
        </p>
        <p className={`text-sm font-semibold ${tokens.text}`}>
          {formatString(s.track_current_status, {
            status: orderStatusLabelFor(lang, order.status),
          })}
        </p>
        <p className={`text-xs ${tokens.faint}`}>
          {formatRecordedAtFor(lang, order.createdAt)}
        </p>
        <Link
          href="/orders"
          className={`inline-block text-xs ${tokens.accent} hover:opacity-80 transition`}
        >
          {s.orders_my}
        </Link>
      </header>

      {/*
        A failed poll keeps the order on screen: it only marks the data stale
        and offers the retry the poller's backoff would otherwise do silently.
      */}
      {pollError && (
        <div
          role="status"
          className={`${tokens.surface} rounded-2xl border ${tokens.surfaceBorder} shadow-sm px-4 py-3 flex items-center justify-between gap-3 flex-wrap text-sm`}
        >
          <span className="flex items-center gap-2 min-w-0">
            {pollError === "connection" ? (
              <WifiOff size={16} className={`shrink-0 ${tokens.error}`} />
            ) : (
              <AlertTriangle size={16} className={`shrink-0 ${tokens.error}`} />
            )}
            <span className={tokens.muted}>
              {updatedAt
                ? formatString(s.track_last_updated_line, {
                    relative: formatRelativeFor(lang, updatedAt),
                  })
                : s.track_loading}
            </span>
          </span>
          <button
            type="button"
            onClick={onRetryPoll}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border ${tokens.fieldBorder} ${tokens.text} text-xs hover:opacity-80 transition cursor-pointer`}
          >
            <RefreshCw size={14} />
            {s.common_retry}
          </button>
        </div>
      )}

      <OrderTimeline
        status={order.status}
        statusHistory={order.statusHistory}
        lang={lang}
        tokens={tokens}
      />

      <section
        className={`${tokens.surface} rounded-2xl border ${tokens.surfaceBorder} shadow-sm p-5 space-y-3`}
      >
        <h2 className={`text-lg font-bold ${tokens.heading}`}>
          {s.track_items_title}
        </h2>
        <ul className={`divide-y ${tokens.divider}`}>
          {order.items.map((item) => (
            <li
              key={item.menuItemId}
              className="py-2 flex items-center justify-between gap-3 flex-wrap text-sm"
            >
              <span className={`${tokens.text} flex-1 min-w-0 truncate`}>
                {item.nameSnapshot}
                <span className={`${tokens.faint} mr-2`}>
                  × {formatNumberFor(lang, item.qty)}
                </span>
              </span>
              <span
                className={`${tokens.accent} font-semibold whitespace-nowrap`}
              >
                {formatPriceFor(lang, item.lineTotal)}
              </span>
            </li>
          ))}
        </ul>
        <div
          className={`pt-3 border-t ${tokens.surfaceBorder} space-y-1`}
        >
          {order.discount > 0 && (
            <div className="flex items-center justify-between gap-3 flex-wrap text-sm">
              <span className={tokens.muted}>{s.checkout_discount}</span>
              <span className={`font-semibold ${tokens.success}`}>
                {formatPriceFor(lang, order.discount)}
              </span>
            </div>
          )}
          {order.discountCode && (
            <p className={`text-xs ${tokens.muted}`}>
              {formatString(s.track_discount_code_line, {
                code: order.discountCode,
              })}
            </p>
          )}
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <span className={`text-sm font-medium ${tokens.text}`}>
              {s.checkout_total}
            </span>
            <span className={`text-xl font-bold ${tokens.accent}`}>
              {formatPriceFor(lang, order.total)}
            </span>
          </div>
        </div>
      </section>

      <section
        className={`${tokens.surface} rounded-2xl border ${tokens.surfaceBorder} shadow-sm p-5 space-y-2 text-sm ${tokens.text}`}
      >
        <p>
          {formatString(s.track_order_type_line, {
            type: orderTypeLabelFor(lang, order.type),
          })}
          {order.table
            ? formatString(s.track_table_suffix, { table: order.table })
            : ""}
        </p>
        <p>{formatString(s.track_customer_line, { name: order.customerName })}</p>
        {order.notes?.trim() && (
          <p>{formatString(s.track_note_line, { note: order.notes.trim() })}</p>
        )}
        <p>
          {formatString(s.track_created_at_line, {
            date: formatDateTimeFor(lang, order.createdAt),
          })}
        </p>
        {order.etaMinutes != null && (
          <p>
            {formatString(s.track_eta_line, {
              minutes: formatNumberFor(lang, order.etaMinutes),
            })}
          </p>
        )}
        {updatedAt && (
          <p className={`text-xs ${tokens.faint}`}>
            {formatString(s.track_last_updated_line, {
              relative: formatRelativeFor(lang, updatedAt),
            })}
          </p>
        )}
      </section>

      {/*
        Cancelling is only offered while the restaurant can still act on it
        (`pending` / `confirmed`). Past that the button is gone rather than
        greyed out, and the reason box only appears once the customer has
        actually chosen to cancel.
      */}
      {canCancel &&
        (cancelOpen ? (
          <form
            onSubmit={cancel}
            className={`${tokens.surface} rounded-2xl border ${tokens.surfaceBorder} shadow-sm p-5 space-y-3`}
          >
            <h2 className={`text-sm font-semibold ${tokens.heading}`}>
              {s.track_cancel_title}
            </h2>
            <div className="flex flex-col space-y-1">
              <label
                htmlFor="track-cancel-reason"
                className={`text-sm font-medium ${tokens.text}`}
              >
                {s.track_cancel_reason_label}
              </label>
              <textarea
                id="track-cancel-reason"
                rows={3}
                maxLength={500}
                placeholder={s.track_cancel_reason_placeholder}
                className={`w-full py-2 px-3 rounded-lg border ${tokens.field} ${tokens.fieldBorder} focus:ring-2 focus:outline-none ${tokens.focusRing} text-sm ${tokens.text} transition`}
                {...registerCancel("reason")}
              />
              {cancelErrors.reason && (
                <p className={`text-sm ${tokens.error}`}>
                  {cancelErrors.reason.message}
                </p>
              )}
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <button
                type="submit"
                disabled={cancelling || cancelSubmitting}
                className={`flex-1 px-5 py-2.5 rounded-xl ${tokens.destructiveSolid} text-sm font-semibold transition disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer`}
              >
                {cancelling || cancelSubmitting
                  ? s.common_please_wait
                  : s.track_cancel_confirm}
              </button>
              <button
                type="button"
                onClick={() => setCancelOpen(false)}
                disabled={cancelling}
                className={`px-5 py-2.5 rounded-xl ${tokens.page} ${tokens.text} border ${tokens.fieldBorder} text-sm hover:opacity-80 transition disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer`}
              >
                {s.common_cancel}
              </button>
            </div>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setCancelOpen(true)}
            className={`w-full px-5 py-2.5 rounded-xl ${tokens.surface} ${tokens.error} border ${tokens.fieldBorder} text-sm font-medium hover:opacity-80 transition cursor-pointer`}
          >
            {s.track_cancel_title}
          </button>
        ))}

      {!canCancel && order.status !== "cancelled" && (
        <p className={`text-center text-xs ${tokens.faint} print:hidden`}>
          {s.track_cancel_unavailable}
        </p>
      )}

      <div className="print:hidden">
        <button
          type="button"
          onClick={() => window.print()}
          className={`w-full px-5 py-2.5 rounded-xl ${tokens.surface} ${tokens.text} border ${tokens.fieldBorder} text-sm font-medium hover:opacity-80 transition cursor-pointer flex items-center justify-center gap-2`}
        >
          <Printer size={16} aria-hidden="true" />
          {s.track_print_receipt}
        </button>
      </div>

      <section
        id="track-receipt"
        aria-label={s.track_receipt_title}
        className={`${tokens.surface} rounded-2xl border ${tokens.surfaceBorder} shadow-sm p-5 space-y-3 print:shadow-none print:border-black print:bg-white print:text-black`}
      >
        <h2 className={`text-lg font-bold ${tokens.heading} print:text-black`}>
          {s.track_receipt_title}
        </h2>
        <p dir="ltr" className="text-2xl font-extrabold print:text-black">
          {order.orderNumber}
        </p>
        <p className={`text-sm ${tokens.text} print:text-black`}>
          {formatString(s.track_current_status, {
            status: orderStatusLabelFor(lang, order.status),
          })}
        </p>
        <ul className={`divide-y ${tokens.divider} print:divide-black`}>
          {order.items.map((item) => (
            <li
              key={item.menuItemId}
              className="py-2 flex items-center justify-between gap-3 flex-wrap text-sm"
            >
              <span className="flex-1 min-w-0 truncate print:text-black">
                {item.nameSnapshot}
                <span className={`mr-2 print:text-black`}>
                  × {formatNumberFor(lang, item.qty)}
                </span>
              </span>
              <span className="font-semibold whitespace-nowrap print:text-black">
                {formatPriceFor(lang, item.lineTotal)}
              </span>
            </li>
          ))}
        </ul>
        <div className="pt-3 border-t print:border-black space-y-1">
          {order.discount > 0 && (
            <div className="flex items-center justify-between gap-3 flex-wrap text-sm">
              <span className="print:text-black">{s.checkout_discount}</span>
              <span className="font-semibold print:text-black">
                {formatPriceFor(lang, order.discount)}
              </span>
            </div>
          )}
          {order.discountCode && (
            <p className="text-xs print:text-black">
              {formatString(s.track_discount_code_line, {
                code: order.discountCode,
              })}
            </p>
          )}
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <span className="text-sm font-medium print:text-black">
              {s.checkout_total}
            </span>
            <span className="text-xl font-bold print:text-black">
              {formatPriceFor(lang, order.total)}
            </span>
          </div>
        </div>
        <p className={`text-xs ${tokens.faint} print:text-black`}>
          {formatString(s.track_created_at_line, {
            date: formatDateTimeFor(lang, order.createdAt),
          })}
        </p>
      </section>
      <style>{`@media print {
        body * { visibility: hidden; }
        #track-receipt, #track-receipt * { visibility: visible; }
        #track-receipt { position: absolute; top: 0; right: 0; left: 0; margin: 0 auto; max-width: 100%; border: none; box-shadow: none; }
      }`}</style>
    </div>
  );
}
