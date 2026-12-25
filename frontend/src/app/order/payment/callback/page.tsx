"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AlertTriangle, Loader2, RotateCcw } from "lucide-react";
import { DEFAULT_MENU_THEME } from "@/features/menu/themes";
import { OrderThemeShell, orderThemeTokens } from "@/features/order/theme";
import {
  PublicStringsProvider,
  usePublicStrings,
} from "@/features/i18n/public-strings-context";
import type { PublicStrings } from "@/features/i18n/public-strings";
import {
  parseCallbackParams,
  type CallbackSuccess,
} from "@/features/subscription/payment-callback";
import {
  classifyVerifyError,
  isRetryableVerifyError,
  orderErrorInput,
  type VerifyErrorKind,
} from "@/features/order/payment";
import { verifyOrderPayment } from "@/store/order/action";
import type { PaymentVerifyResultType } from "@/store/order/orderSlice";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

/**
 * The gateway's return URL for an order payment (#312).
 *
 * It reads `trackId` / `success` / `status` / `orderId` from the query string
 * (the same pure parser the subscription callback uses), posts them to the
 * public verify endpoint and follows the `redirectUrl` the server answers
 * with. The order is identified by the trackId only - never by an id from
 * the client.
 *
 * The page renders one of four cards, never an empty one: loading, invalid
 * link (no usable trackId), failed verification (with a retry) or the
 * redirect in flight.
 */
export default function OrderPaymentCallbackPage() {
  return (
    <OrderThemeShell theme={DEFAULT_MENU_THEME}>
      <PublicStringsProvider lang="fa">
        <PaymentCallbackContent />
      </PublicStringsProvider>
    </OrderThemeShell>
  );
}

/** One message per decision the classifier can return. */
function verifyErrorLabel(s: PublicStrings, kind: VerifyErrorKind): string {
  switch (kind) {
    case "not-found":
      return s.payment_callback_invalid;
    case "not-pending":
    case "amount-changed":
    case "payment-pending":
    case "cancelled":
      return s.payment_verify_error_conflict;
    case "gateway-failed":
    case "transient":
    case "throttled":
      return s.payment_verify_error_gateway;
    case "gateway-not-configured":
      return s.payment_verify_error_unavailable;
    case "auth":
      return s.payment_verify_error_auth;
    default:
      return s.payment_verify_error_unknown;
  }
}

function PaymentCallbackContent() {
  const dispatch = useAppDispatch();
  const router = useRouter();
  const { dir, strings: s } = usePublicStrings();
  const tokens = orderThemeTokens(DEFAULT_MENU_THEME);
  const pending = useAppSelector((state) => state.order.paymentPending);

  const [trackId, setTrackId] = useState<string | null>(null);
  const [success, setSuccess] = useState<CallbackSuccess | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [orderId, setOrderId] = useState<string | null>(null);
  const [paramsReady, setParamsReady] = useState(false);
  const [errorKind, setErrorKind] = useState<VerifyErrorKind | null>(null);
  // Strict mode mounts the effect twice; one verify per visit is enough (the
  // endpoint is idempotent, but the extra request would be pointless).
  const startedRef = useRef(false);

  // `window.location.search` is only readable after mount, like the
  // subscription callback: reading it in an effect keeps SSR markup stable.
  useEffect(() => {
    const params = parseCallbackParams(window.location.search);
    setTrackId(params.trackId);
    setSuccess(params.success);
    setStatus(params.status);
    setOrderId(params.orderId);
    setParamsReady(true);
  }, []);

  const verify = useCallback(() => {
    if (!trackId) return;
    setErrorKind(null);
    // Public route: the thunk rejects locally, so a bad link never logs the
    // visitor out. A failed callback (`success=0`) still verifies - the
    // server closes the intent and answers the failed result (both are
    // managed 200s).
    dispatch(
      verifyOrderPayment({
        trackId,
        ...(success ? { success } : {}),
        ...(status ? { status } : {}),
        ...(orderId ? { orderId } : {}),
      })
    )
      .unwrap()
      .then((res) => {
        const data = (res as { data?: PaymentVerifyResultType })?.data;
        const fallback = data
          ? `/order/payment/result?status=${data.status}&orderId=${encodeURIComponent(
              data.orderId
            )}`
          : "";
        const target = data?.redirectUrl || fallback;
        if (!target) {
          setErrorKind("rejected");
          return;
        }
        // The server normally answers a frontend path; an absolute gateway
        // URL still has to leave the app rather than confuse the router.
        if (/^https?:\/\//i.test(target)) window.location.assign(target);
        else router.replace(target);
      })
      .catch((err) => {
        setErrorKind(classifyVerifyError(orderErrorInput(err)));
      });
  }, [trackId, success, status, orderId, dispatch, router]);

  useEffect(() => {
    if (!paramsReady || !trackId || startedRef.current) return;
    startedRef.current = true;
    verify();
  }, [paramsReady, trackId, verify]);

  const retry = () => {
    if (pending) return;
    verify();
  };

  return (
    <main dir={dir} className="min-h-dvh grid place-items-center p-4">
      <div
        className={`w-full max-w-md rounded-2xl ${tokens.surface} border ${tokens.surfaceBorder} shadow-lg p-8 text-center space-y-4`}
      >
        <h1 className={`text-xl font-bold ${tokens.heading}`}>
          {s.payment_callback_title}
        </h1>

        {!paramsReady || (trackId && pending) ? (
          <p
            aria-busy="true"
            className={`flex items-center justify-center gap-2 text-sm ${tokens.muted}`}
          >
            <Loader2
              size={20}
              className="animate-spin motion-reduce:animate-none"
            />
            {s.payment_callback_verifying}
          </p>
        ) : !trackId ? (
          <p className={`flex items-start gap-2 text-sm ${tokens.muted}`}>
            <AlertTriangle size={18} className="shrink-0 mt-0.5" />
            {success === "0"
              ? s.payment_callback_failed
              : s.payment_callback_invalid}
          </p>
        ) : errorKind ? (
          <div className="space-y-4">
            <p className={`flex items-start gap-2 text-sm ${tokens.error}`}>
              <AlertTriangle size={18} className="shrink-0 mt-0.5" />
              {verifyErrorLabel(s, errorKind)}
            </p>
            {isRetryableVerifyError(errorKind) && (
              <button
                type="button"
                onClick={retry}
                className={`inline-flex items-center justify-center gap-2 w-full px-5 py-2 rounded-xl text-sm transition cursor-pointer ${tokens.accentSolid}`}
              >
                <RotateCcw size={16} />
                {s.payment_callback_retry}
              </button>
            )}
          </div>
        ) : (
          <p
            aria-busy="true"
            className={`flex items-center justify-center gap-2 text-sm ${tokens.muted}`}
          >
            <Loader2
              size={20}
              className="animate-spin motion-reduce:animate-none"
            />
            {s.payment_callback_verifying}
          </p>
        )}

        <div className="pt-2">
          <Link
            href="/orders"
            className={`text-sm underline transition hover:opacity-80 ${tokens.muted}`}
          >
            {s.payment_callback_back}
          </Link>
        </div>
      </div>
    </main>
  );
}
