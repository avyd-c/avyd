"use client";

import { Clock, CreditCard } from "lucide-react";
import { usePublicStrings } from "@/features/i18n/public-strings-context";
import type { menuBusinessType } from "@/store/menu/menuSlice";

/** Saturday first, the same order the backend's `WORKING_DAYS` uses. */
const WEEK = ["sat", "sun", "mon", "tue", "wed", "thu", "fri"] as const;

/**
 * Opening hours and accepted payment methods on the public menu (#205).
 *
 * Shared by the three themes: `PublicMenuClient` renders it once around the
 * theme, so Classic, Midnight and Garden get the same information without
 * three copies. Every string comes from `usePublicStrings()`; the hours
 * themselves are the owner's `HH:MM-HH:MM` wire values, kept LTR in a `dir`
 * span because they are a code, not prose.
 *
 * Renders nothing without a `business` block: an old cached menu has none and
 * means "everything enabled", not "closed".
 */
export default function BusinessInfo({
  business,
}: {
  business?: menuBusinessType;
}) {
  const { strings: s } = usePublicStrings();
  if (!business) return null;

  const dayLabels: Record<string, string> = {
    sat: s.day_sat,
    sun: s.day_sun,
    mon: s.day_mon,
    tue: s.day_tue,
    wed: s.day_wed,
    thu: s.day_thu,
    fri: s.day_fri,
  };
  const paymentLabels: Record<string, string> = {
    cash: s.payment_cash,
    card: s.payment_card,
    online: s.payment_online,
    wallet: s.payment_wallet,
  };

  const hours = WEEK.flatMap((day) => {
    const range = business.workingHours?.[day];
    return typeof range === "string" && range.trim()
      ? [{ day, label: dayLabels[day], range: range.trim() }]
      : [];
  });

  const payments = (business.paymentMethods ?? []).map((method) => ({
    method,
    label: paymentLabels[method] ?? method,
  }));

  if (hours.length === 0 && payments.length === 0) return null;

  return (
    <section
      aria-label={
        hours.length > 0 ? s.menu_working_hours : s.menu_payment_methods
      }
      className="mx-4 mt-4 rounded-2xl border border-stone-200 bg-white px-4 py-3 text-sm text-stone-700 shadow-sm space-y-2 dark:border-white/10 dark:bg-night-800 dark:text-stone-300"
    >
      {hours.length > 0 && (
        <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
          <span className="inline-flex items-center gap-1 font-semibold text-ember-700 dark:text-amber-400">
            <Clock size={14} aria-hidden="true" />
            {s.menu_working_hours}
          </span>
          {hours.map(({ day, label, range }) => (
            <span key={day} className="whitespace-nowrap">
              {label}:{" "}
              <span dir="ltr" className="font-medium text-stone-900 dark:text-stone-100">
                {range}
              </span>
            </span>
          ))}
        </div>
      )}
      {payments.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="inline-flex items-center gap-1 font-semibold text-ember-700 dark:text-amber-400">
            <CreditCard size={14} aria-hidden="true" />
            {s.menu_payment_methods}
          </span>
          {payments.map(({ method, label }) => (
            <span
              key={method}
              className="rounded-full border border-stone-200 bg-sand-50 px-2 py-0.5 text-xs text-stone-700 dark:border-white/10 dark:bg-white/5 dark:text-stone-200"
            >
              {label}
            </span>
          ))}
        </div>
      )}
    </section>
  );
}
