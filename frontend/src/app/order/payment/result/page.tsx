"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Loader2, XCircle } from "lucide-react";
import { DEFAULT_MENU_THEME } from "@/features/menu/themes";
import { OrderThemeShell, orderThemeTokens } from "@/features/order/theme";
import {
  PublicStringsProvider,
  usePublicStrings,
} from "@/features/i18n/public-strings-context";

/**
 * Where the order payment callback sends the visitor after verification
 * (#312): `?status=paid|failed&orderId=...`.
 *
 * It renders the outcome only - the server already decided it - and links to
 * the browser's own order history, because the tracking page needs the
 * one-time `cancelToken` this page does not have.
 */
export default function OrderPaymentResultPage() {
  return (
    <OrderThemeShell theme={DEFAULT_MENU_THEME}>
      <PublicStringsProvider lang="fa">
        <PaymentResultContent />
      </PublicStringsProvider>
    </OrderThemeShell>
  );
}

function PaymentResultContent() {
  const { dir, strings: s } = usePublicStrings();
  const tokens = orderThemeTokens(DEFAULT_MENU_THEME);
  // The query string is only readable after mount, so the first paint is the
  // loader - identical on the server and the client.
  const [params, setParams] = useState<{
    status: "paid" | "failed";
    orderId: string;
  } | null>(null);

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    setParams({
      status: query.get("status") === "paid" ? "paid" : "failed",
      orderId: query.get("orderId") ?? "",
    });
  }, []);

  const paid = params?.status === "paid";

  return (
    <main dir={dir} className="min-h-dvh grid place-items-center p-4">
      <div
        className={`w-full max-w-md rounded-2xl ${tokens.surface} border ${tokens.surfaceBorder} shadow-lg p-8 text-center space-y-4`}
      >
        <h1 className={`text-xl font-bold ${tokens.heading}`}>
          {s.payment_result_title}
        </h1>

        {!params ? (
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
        ) : (
          <>
            <span
              className={`w-16 h-16 rounded-full ${tokens.field} flex items-center justify-center mx-auto ${
                paid ? tokens.success : tokens.error
              }`}
            >
              {paid ? <CheckCircle2 size={32} /> : <XCircle size={32} />}
            </span>
            <p
              className={`text-lg font-bold ${
                paid ? tokens.success : tokens.error
              }`}
            >
              {paid
                ? s.payment_result_paid_title
                : s.payment_result_failed_title}
            </p>
            <p className={`text-sm ${tokens.muted}`}>
              {paid
                ? s.payment_result_paid_body
                : s.payment_result_failed_body}
            </p>
            {params.orderId && (
              <p className={`text-xs ${tokens.faint}`}>
                {s.payment_result_order_id}:{" "}
                <span dir="ltr" className="font-mono break-all">
                  {params.orderId}
                </span>
              </p>
            )}
            <div className="flex flex-col gap-2 pt-2">
              <Link
                href="/orders"
                className={`inline-flex items-center justify-center px-5 py-2 rounded-xl text-sm transition ${tokens.accentSolid}`}
              >
                {s.payment_result_orders}
              </Link>
              <Link
                href="/"
                className={`inline-flex items-center justify-center px-5 py-2 rounded-xl ${tokens.page} ${tokens.text} border ${tokens.fieldBorder} text-sm transition hover:opacity-90`}
              >
                {s.payment_result_home}
              </Link>
            </div>
          </>
        )}
      </div>
    </main>
  );
}
