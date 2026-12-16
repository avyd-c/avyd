"use client";

import { useCallback, useEffect, useState } from "react";
import { Gift, RefreshCw, Star, TrendingUp } from "lucide-react";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { ErrorState } from "@/components/ErrorState";
import Pagination from "@/components/dashboard/Pagination";
import PlanUpgradePrompt from "@/components/subscription/PlanUpgradePrompt";
import { getPlanLimitRequiredPlan } from "@/libs/api-errors";
import { formatNumber, formatPrice } from "@/libs/price";
import { formatFaDateTime } from "@/features/order/constants";
import { loadErrorMessage } from "@/features/dashboard/load-state";
import {
  POINTS_PAGE_SIZE,
  POINTS_REASONS,
  POINTS_REASON_LABELS,
  isPointsReason,
  pointsPageInfo,
  pointsReasonLabel,
  pointsReasonTone,
  pointsValueToman,
  redemptionState,
  type PointsReason,
} from "./points";
import { getCustomerPoints } from "@/store/customer/action";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

/**
 * The points tab of the customer 360 (#324).
 *
 * It reads the one points endpoint the API exposes today,
 * `GET /customer/:id/points`: the balance, the points expiring in 30 days and
 * the append-only ledger page, priced at the tenant's point value. The plan
 * gate is the server's 403, rendered as the upgrade prompt instead of a retry
 * that can only fail again.
 */
export function PointsPanel({ customerId }: { customerId: string }) {
  const dispatch = useAppDispatch();
  const points = useAppSelector((state) => state.customer.points);
  const user = useAppSelector((state) => state.user.user);
  const [page, setPage] = useState(1);
  const [reason, setReason] = useState<PointsReason | "">("");

  const load = useCallback(() => {
    dispatch(
      getCustomerPoints({
        customerId,
        page,
        limit: POINTS_PAGE_SIZE,
        ...(reason ? { reason } : {}),
      }),
    );
  }, [dispatch, customerId, page, reason]);

  useEffect(() => {
    load();
  }, [load]);

  // The reason filter narrows the ledger, so it starts again at page 1.
  const changeReason = (value: string) => {
    setReason(isPointsReason(value) ? value : "");
    setPage(1);
  };

  const { totalPages, safePage } = pointsPageInfo(
    points.total,
    page,
    POINTS_PAGE_SIZE,
  );
  // Only a settled page may clamp the requested one: while a request is in
  // flight the slice intentionally holds no total, and reading that as "page 1
  // is the only page" would bounce every pagination click back.
  const pointsLoaded =
    points.customerId === customerId &&
    !points.pending &&
    !points.lastError;
  useEffect(() => {
    if (pointsLoaded && page !== safePage) setPage(safePage);
  }, [pointsLoaded, page, safePage]);

  // The tenant value lives on the owner row. An employee session carries the
  // EmployeeSerializer payload instead, which has no loyalty settings, so the
  // value is *unknown* there - never a 0 Toman liability for a real balance.
  const redemptionValue =
    typeof user?.loyaltyRedemptionValue === "number"
      ? user.loyaltyRedemptionValue
      : undefined;
  const valueKnown = redemptionValue !== undefined;
  const outstandingValue = pointsValueToman(points.balance, redemptionValue);
  const redemption = redemptionState({
    enabled: user?.loyaltyEnabled,
    redemptionValue,
    balance: points.balance,
  });
  const requiredPlan = getPlanLimitRequiredPlan(points.lastError);
  const hasError = Boolean(points.lastError);
  const isReady =
    !points.pending && !hasError && points.customerId === customerId;
  // Before the first answer there is no row and no error: that is loading,
  // never an empty ledger.
  const showLoading = points.pending || (!isReady && !hasError);

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <h2 className="text-lg font-semibold text-stone-900 dark:text-stone-100 flex items-center gap-2">
          <Gift size={18} className="text-ember-600 dark:text-ember-200" />
          امتیازهای باشگاه مشتریان
        </h2>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={load}
          disabled={points.pending}
          className="gap-2"
        >
          <RefreshCw
            size={14}
            className={points.pending ? "animate-spin" : ""}
          />
          بروزرسانی
        </Button>
      </div>

      {showLoading && (
        <p className="py-6 text-center text-sm text-stone-500 dark:text-stone-400">
          در حال دریافت...
        </p>
      )}

      {!points.pending && hasError && requiredPlan !== undefined && (
        <PlanUpgradePrompt
          title="باشگاه مشتریان در پلن شما نیست"
          description="برای دیدن و خرج کردن امتیاز مشتریان، پلن خود را ارتقا دهید."
          requiredPlan={requiredPlan}
        />
      )}

      {!points.pending && hasError && requiredPlan === undefined && (
        <ErrorState
          error={points.lastError}
          message={loadErrorMessage(
            points.lastError,
            "دریافت امتیازهای مشتری انجام نشد",
          )}
          onRetry={load}
        />
      )}

      {isReady && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div className="rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 p-4 min-w-0">
              <p className="text-xs text-stone-500 dark:text-stone-400 flex items-center gap-1">
                <Star size={14} className="shrink-0" />
                مانده امتیاز
              </p>
              <p className="mt-1 text-2xl font-bold text-stone-900 dark:text-stone-100">
                {formatNumber(points.balance)}
              </p>
            </div>
            <div className="rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 p-4 min-w-0">
              <p className="text-xs text-stone-500 dark:text-stone-400">
                در معرض انقضا (۳۰ روز)
              </p>
              <p className="mt-1 text-2xl font-bold text-amber-600 dark:text-amber-300">
                {formatNumber(points.expiringSoon)}
              </p>
            </div>
            <div className="rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 p-4 min-w-0">
              <p className="text-xs text-stone-500 dark:text-stone-400 flex items-center gap-1">
                <TrendingUp size={14} className="shrink-0" />
                ارزش مانده امتیازها
              </p>
              <p className="mt-1 text-2xl font-bold text-ember-600 dark:text-ember-200">
                {valueKnown ? formatPrice(outstandingValue) : "—"}
              </p>
              {!valueKnown && (
                <p className="text-xs text-stone-500 dark:text-stone-400">
                  ارزش هر امتیاز برای این حساب در دسترس نیست
                </p>
              )}
            </div>
          </div>

          <div
            role="status"
            className={`rounded-xl border px-3 py-2 text-xs ${
              redemption.canRedeem
                ? "border-green-500/30 bg-green-500/10 text-green-700 dark:border-green-400/30 dark:bg-green-500/15 dark:text-green-300"
                : "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:border-amber-400/30 dark:bg-amber-500/15 dark:text-amber-300"
            }`}
          >
            {redemption.canRedeem
              ? redemption.maxPoints !== null
                ? `با این مانده، حداکثر ${formatNumber(redemption.maxPoints)} امتیاز قابل خرج است.`
                : "امتیازهای این مشتری در سفارش‌های پنل کارکنان قابل خرج است."
              : redemption.reason}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label
              htmlFor="points-reason"
              className="text-sm font-medium text-stone-700 dark:text-stone-300"
            >
              دلیل
            </label>
            <select
              id="points-reason"
              value={reason}
              onChange={(e) => changeReason(e.target.value)}
              className="py-2 px-3 rounded-xl border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-900 dark:text-stone-100 focus:ring-2 focus:ring-ember-500 focus:outline-none transition motion-reduce:transition-none cursor-pointer"
            >
              <option value="">همه</option>
              {POINTS_REASONS.map((r) => (
                <option key={r} value={r}>
                  {POINTS_REASON_LABELS[r]}
                </option>
              ))}
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-right">
              <thead className="text-xs uppercase text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-white/10">
                <tr>
                  <th className="px-4 py-3">تاریخ</th>
                  <th className="px-4 py-3">دلیل</th>
                  <th className="px-4 py-3">تغییر</th>
                  <th className="px-4 py-3">انقضا</th>
                </tr>
              </thead>
              <tbody>
                {points.entries.map((entry) => (
                  <tr
                    key={entry.id}
                    className="border-b border-stone-100 dark:border-white/5 hover:bg-stone-50 dark:hover:bg-white/5 transition-colors motion-reduce:transition-none"
                  >
                    <td className="px-4 py-3 whitespace-nowrap text-stone-600 dark:text-stone-300">
                      {formatFaDateTime(entry.createdAt)}
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={pointsReasonTone(entry.reason)}>
                        {pointsReasonLabel(entry.reason)}
                      </Badge>
                    </td>
                    <td
                      className={`px-4 py-3 font-semibold whitespace-nowrap ${
                        entry.delta >= 0
                          ? "text-green-600 dark:text-green-400"
                          : "text-red-600 dark:text-red-400"
                      }`}
                    >
                      {entry.delta > 0 ? "+" : ""}
                      {formatNumber(entry.delta)}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-xs text-stone-500 dark:text-stone-400">
                      {entry.expiresAt
                        ? formatFaDateTime(entry.expiresAt)
                        : "بدون انقضا"}
                    </td>
                  </tr>
                ))}

                {points.entries.length === 0 && (
                  <tr>
                    <td
                      colSpan={4}
                      className="text-center py-6 text-stone-500 dark:text-stone-400"
                    >
                      هنوز امتیازی برای این مشتری ثبت نشده است.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <Pagination
            currentPage={safePage}
            totalPages={totalPages}
            onPageChange={setPage}
          />
        </div>
      )}
    </Card>
  );
}
