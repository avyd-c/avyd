"use client";

import { useMemo } from "react";
import { Wallet } from "lucide-react";
import { Badge } from "@/components/Badge";
import { Card } from "@/components/Card";
import { ErrorState, StaleNotice } from "@/components/ErrorState";
import { loadErrorMessage } from "@/features/dashboard/load-state";
import { formatNumber, formatPrice } from "@/libs/price";
import { formatBaseQuantity } from "./stock";
import {
  sortValuationLines,
  valuationShare,
  valuationTotal,
  type ValuationType,
} from "./valuation";

/**
 * The valuation report section (#204): `GET /inventory/valuation` grouped per
 * item with each row's share of the tenant total. Read-only; the data is
 * already in the inventory slice.
 *
 * The three outcomes are distinct on purpose: a failed fetch is an error with a
 * retry, a failed refresh over existing rows is a stale notice, and only a
 * settled, successful, empty report says there is nothing to value.
 */
export function ValuationSection({
  valuation,
  pending = false,
  error,
  onRetry,
}: {
  valuation: ValuationType | null;
  /** A fetch is in flight; only used before the first report arrives. */
  pending?: boolean;
  /** The raw failure behind the request (envelope or axios error). */
  error?: unknown;
  onRetry?: () => void;
}) {
  const lines = useMemo(
    () => sortValuationLines(valuation?.lines ?? []),
    [valuation]
  );
  const total = valuationTotal(valuation);

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <h2 className="text-lg font-semibold text-stone-900 dark:text-stone-100 flex items-center gap-2">
          <Wallet size={18} className="text-ember-600 dark:text-ember-200" />
          ارزش موجودی به تفکیک کالا
        </h2>
        <span className="text-sm text-stone-500 dark:text-stone-400">
          جمع کل:{" "}
          <b className="text-base text-ember-700 dark:text-ember-200">
            {formatPrice(total)}
          </b>
        </span>
      </div>

      {lines.length === 0 ? (
        error ? (
          <ErrorState
            compact
            error={error}
            message={loadErrorMessage(
              error,
              "دریافت ارزش موجودی انجام نشد"
            )}
            onRetry={() => onRetry?.()}
          />
        ) : (
          <p className="text-center py-6 text-sm text-stone-500 dark:text-stone-400">
            {pending && !valuation
              ? "در حال دریافت..."
              : "کالایی برای ارزش‌گذاری وجود ندارد"}
          </p>
        )
      ) : (
        <>
          {error && (
            <div className="mb-3">
              <StaleNotice onRetry={onRetry} />
            </div>
          )}
          {/* Desktop table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm text-right">
              <thead className="text-xs uppercase text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-white/10">
                <tr>
                  <th className="px-4 py-3">کالا</th>
                  <th className="px-4 py-3 text-center">موجودی</th>
                  <th className="px-4 py-3">سهم از ارزش</th>
                  <th className="px-4 py-3 text-center">ارزش</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((line) => (
                  <tr
                    key={line.itemId}
                    className="border-b border-stone-100 dark:border-white/5 hover:bg-stone-50 dark:hover:bg-white/5 transition-colors motion-reduce:transition-none"
                  >
                    <td className="px-4 py-3">
                      <span className="font-medium text-stone-900 dark:text-stone-100">
                        {line.name}
                      </span>
                      {line.lowStock && (
                        <Badge tone="warning" className="ms-2">
                          کم‌موجودی
                        </Badge>
                      )}
                    </td>
                    <td className="px-4 py-3 text-center text-stone-600 dark:text-stone-300 whitespace-nowrap">
                      {formatBaseQuantity(line.qty, line.baseUnit)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 w-full max-w-48 rounded-full bg-stone-200 dark:bg-white/10">
                          <div
                            className="h-full rounded-full bg-caramel-500"
                            style={{
                              width: `${valuationShare(line.value, total)}%`,
                            }}
                          />
                        </div>
                        <span className="shrink-0 text-xs text-stone-500 dark:text-stone-400">
                          {formatNumber(valuationShare(line.value, total))}٪
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-center font-semibold text-stone-900 dark:text-stone-100 whitespace-nowrap">
                      {formatPrice(line.value)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-stone-200 dark:border-white/10">
                  <td
                    colSpan={3}
                    className="px-4 py-3 font-semibold text-stone-900 dark:text-stone-100"
                  >
                    جمع کل
                  </td>
                  <td className="px-4 py-3 text-center font-bold text-ember-700 dark:text-ember-200 whitespace-nowrap">
                    {formatPrice(total)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          {/* Phone cards */}
          <div className="md:hidden space-y-2">
            {lines.map((line) => (
              <div
                key={line.itemId}
                className="rounded-xl border border-stone-200 dark:border-white/10 p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-medium text-stone-900 dark:text-stone-100">
                    {line.name}
                  </span>
                  {line.lowStock && <Badge tone="warning">کم‌موجودی</Badge>}
                </div>
                <div className="mt-2 flex items-center justify-between gap-2 text-xs text-stone-500 dark:text-stone-400">
                  <span>{formatBaseQuantity(line.qty, line.baseUnit)}</span>
                  <span className="font-semibold text-stone-900 dark:text-stone-100">
                    {formatPrice(line.value)}
                  </span>
                </div>
                <div className="mt-2 h-1.5 w-full rounded-full bg-stone-200 dark:bg-white/10">
                  <div
                    className="h-full rounded-full bg-caramel-500"
                    style={{ width: `${valuationShare(line.value, total)}%` }}
                  />
                </div>
              </div>
            ))}
            <div className="flex items-center justify-between rounded-xl bg-ember-50 dark:bg-ember-500/10 px-3 py-2 text-sm">
              <span className="text-stone-600 dark:text-stone-300">جمع کل</span>
              <b className="text-ember-700 dark:text-ember-200">
                {formatPrice(total)}
              </b>
            </div>
          </div>
        </>
      )}
    </Card>
  );
}
