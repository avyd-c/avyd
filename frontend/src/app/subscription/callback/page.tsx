"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  RotateCcw,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/Button";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { verifyPayment } from "@/store/subscription/action";
import {
  callbackView,
  parseCallbackParams,
  type CallbackSuccess,
} from "@/features/subscription/payment-callback";

const BILLING_PATH = "/dashboard/settings/billing";

export default function SubscriptionCallbackPage() {
  const dispatch = useAppDispatch();
  const { verifyResult, pending, error } = useAppSelector((s) => s.subscription);
  const [trackId, setTrackId] = useState<string | null>(null);
  const [success, setSuccess] = useState<CallbackSuccess | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [orderId, setOrderId] = useState<string | null>(null);
  const [paramsReady, setParamsReady] = useState(false);
  const [started, setStarted] = useState(false);

  useEffect(() => {
    const params = parseCallbackParams(window.location.search);
    setTrackId(params.trackId);
    setSuccess(params.success);
    setStatus(params.status);
    setOrderId(params.orderId);
    setParamsReady(true);
  }, []);

  useEffect(() => {
    if (!trackId || started) return;
    setStarted(true);
    // A failed callback (`success=0`) still goes to verify: the backend
    // closes the pending subscription and releases the reserved discount
    // on that call.
    dispatch(
      verifyPayment({
        trackId,
        ...(success ? { success } : {}),
        ...(status ? { status } : {}),
        ...(orderId ? { orderId } : {}),
      })
    );
  }, [trackId, success, status, orderId, started, dispatch]);

  const view = callbackView({
    trackId,
    success,
    status,
    pending,
    attempted: started,
    paramsReady,
    verifyResult,
    error,
  });

  const retry = () => {
    if (!trackId) return;
    dispatch(
      verifyPayment({
        trackId,
        ...(success ? { success } : {}),
        ...(status ? { status } : {}),
        ...(orderId ? { orderId } : {}),
      })
    );
  };

  return (
    <div className="min-h-dvh grid place-items-center bg-sand-50 dark:bg-night-900 p-4">
      <div className="max-w-md w-full rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-xl p-6 md:p-8">
        <div className="text-center mb-6">
          <span className="inline-grid place-items-center w-12 h-12 rounded-2xl bg-ember-500 text-white text-2xl font-extrabold mb-4">
            پ
          </span>
          <h1 className="text-xl font-bold text-stone-900 dark:text-stone-100">
            نتیجه پرداخت
          </h1>
        </div>

        {view.kind === "pending" && (
          <div className="flex items-center justify-center gap-2 text-sm text-stone-500 dark:text-stone-400">
            <Loader2
              size={20}
              className="animate-spin text-ember-500 motion-reduce:animate-none"
            />
            در حال تأیید پرداخت...
          </div>
        )}

        {view.kind === "success" && (
          <div className="space-y-2">
            <p className="flex items-center gap-2 text-green-600 dark:text-green-400 font-medium">
              <CheckCircle2 size={20} className="shrink-0" />
              پرداخت با موفقیت تأیید شد.
            </p>
            {view.refId && (
              <p className="text-sm text-stone-600 dark:text-stone-300">
                کد پیگیری: {view.refId}
              </p>
            )}
            {view.endDateLabel && (
              <p className="text-sm text-stone-600 dark:text-stone-300">
                اشتراک شما تا {view.endDateLabel} فعال است.
              </p>
            )}
          </div>
        )}

        {view.kind === "failed" && (
          <div className="space-y-4">
            <p className="flex items-center gap-2 text-red-500 text-sm">
              <XCircle size={20} className="shrink-0" />
              {view.message}
            </p>
            {view.canRetry && (
              <Button
                variant="outline"
                size="sm"
                className="w-full"
                onClick={retry}
              >
                <RotateCcw size={16} className="me-1.5" />
                تلاش دوباره
              </Button>
            )}
          </div>
        )}

        {view.kind === "invalid" && (
          <div className="space-y-3">
            <p className="flex items-center gap-2 text-amber-700 dark:text-amber-300 font-medium">
              <AlertTriangle size={20} className="shrink-0" />
              پرداخت ناتمام / لینک نامعتبر
            </p>
            <p className="text-sm leading-relaxed text-stone-500 dark:text-stone-400">
              {view.message}
            </p>
          </div>
        )}

        <div className="mt-6 text-center">
          <Link
            href={BILLING_PATH}
            className="text-sm text-stone-500 hover:text-ember-600 dark:text-stone-400 dark:hover:text-ember-400 underline transition-colors motion-reduce:transition-none"
          >
            بازگشت به صفحه اشتراک
          </Link>
        </div>
      </div>
    </div>
  );
}
