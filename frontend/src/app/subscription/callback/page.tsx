"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Loader2, XCircle } from "lucide-react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { verifyPayment } from "@/store/subscription/action";

export default function SubscriptionCallbackPage() {
  const dispatch = useAppDispatch();
  const { verifyResult, pending, error } = useAppSelector((s) => s.subscription);
  const [authority, setAuthority] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [started, setStarted] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setAuthority(params.get("Authority"));
    setStatus(params.get("Status"));
  }, []);

  useEffect(() => {
    if (!authority || started) return;
    setStarted(true);
    dispatch(verifyPayment({ authority, status: status || undefined }));
  }, [authority, status, started, dispatch]);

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
        {pending && (
          <div className="flex items-center justify-center gap-2 text-sm text-stone-500 dark:text-stone-400">
            <Loader2
              size={20}
              className="animate-spin text-ember-500 motion-reduce:animate-none"
            />
            در حال تأیید پرداخت...
          </div>
        )}
        {!pending && verifyResult && (
          <div className="space-y-2">
            <p className="flex items-center gap-2 text-green-600 dark:text-green-400 font-medium">
              <CheckCircle2 size={20} className="shrink-0" />
              پرداخت با موفقیت تأیید شد.
            </p>
            {verifyResult.refId !== "" && (
              <p className="text-sm text-stone-600 dark:text-stone-300">کد پیگیری: {String(verifyResult.refId)}</p>
            )}
            <p className="text-sm text-stone-600 dark:text-stone-300">
              اشتراک شما تا {new Date(verifyResult.endDate).toLocaleDateString("fa-IR")} فعال است.
            </p>
          </div>
        )}
        {!pending && !verifyResult && (error || status === "NOK") && (
          <p className="flex items-center gap-2 text-red-500 text-sm">
            <XCircle size={20} className="shrink-0" />
            {error || "پرداخت ناموفق بود."}
          </p>
        )}
        <div className="mt-6 text-center">
          <Link
            href="/dashboard/settings/billing"
            className="text-sm text-stone-500 hover:text-ember-600 dark:text-stone-400 dark:hover:text-ember-400 underline transition-colors motion-reduce:transition-none"
          >
            بازگشت به صفحه اشتراک
          </Link>
        </div>
      </div>
    </div>
  );
}
