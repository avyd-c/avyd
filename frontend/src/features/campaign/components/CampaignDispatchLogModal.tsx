"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Modal from "@/components/Modal";
import { Badge } from "@/components/Badge";
import Pagination from "@/components/dashboard/Pagination";
import { ErrorState } from "@/components/ErrorState";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { getCampaign, getCampaignDispatches } from "@/store/campaign/action";
import {
  clearCurrent,
  clearDispatches,
} from "@/store/campaign/campaignSlice";
import {
  CAMPAIGN_DISPATCH_PAGE_SIZE,
  dispatchCountsSummary,
  dispatchPageInfo,
  dispatchSuccessRate,
} from "../dispatch";
import {
  channelLabel,
  dispatchStatusLabel,
  dispatchStatusTone,
} from "../labels";
import type { CampaignType } from "../types";
import { formatFaDateTime } from "@/features/order/constants";
import { formatNumber } from "@/libs/price";
import { loadErrorMessage } from "@/features/dashboard/load-state";

/**
 * The delivery log of one campaign (#209): one row per claimed recipient with
 * its status, attempts and provider error code, plus the per-status summary
 * from the campaign detail endpoint. Reads only; retries happen through the
 * campaign's own send action.
 */
export function CampaignDispatchLogModal({
  campaign,
  onClose,
}: {
  campaign: CampaignType;
  onClose: () => void;
}) {
  const dispatch = useAppDispatch();
  const log = useAppSelector((state) => state.campaign.dispatches);
  const current = useAppSelector((state) => state.campaign.current);
  const [page, setPage] = useState(1);

  const counts =
    current?._id === campaign._id ? current.dispatchCounts : undefined;
  const summary = dispatchCountsSummary(counts);
  const rate = dispatchSuccessRate(counts);
  const hasCounts = counts !== undefined;

  useEffect(() => {
    dispatch(getCampaign(campaign._id));
  }, [dispatch, campaign._id]);

  useEffect(() => {
    dispatch(
      getCampaignDispatches({
        campaignId: campaign._id,
        page,
        limit: CAMPAIGN_DISPATCH_PAGE_SIZE,
      }),
    );
  }, [dispatch, campaign._id, page]);

  useEffect(
    () => () => {
      dispatch(clearDispatches());
      dispatch(clearCurrent());
    },
    [dispatch],
  );

  const { totalPages, safePage } = dispatchPageInfo(
    log.total,
    page,
    CAMPAIGN_DISPATCH_PAGE_SIZE,
  );
  useEffect(() => {
    // Clamp only once settled. While a page request is in flight the kept
    // total is what stops `safePage` from snapping back to 1 and dropping the
    // in-flight answer through the requestId guard.
    if (!log.pending && page !== safePage) setPage(safePage);
  }, [page, safePage, log.pending]);

  const reload = () =>
    dispatch(
      getCampaignDispatches({
        campaignId: campaign._id,
        page,
        limit: CAMPAIGN_DISPATCH_PAGE_SIZE,
      }),
    );

  const hasRows = log.items.length > 0;

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={`تاریخچه ارسال «${campaign.name}»`}
      maxWidth="max-w-2xl"
      mobileSheet
    >
      <div className="space-y-4">
        {hasCounts ? (
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="success">
              {dispatchStatusLabel("sent")}: {formatNumber(summary.sent)}
            </Badge>
            <Badge tone="danger">
              {dispatchStatusLabel("failed")}: {formatNumber(summary.failed)}
            </Badge>
            <Badge tone="neutral">
              {dispatchStatusLabel("pending")}: {formatNumber(summary.pending)}
            </Badge>
            <span className="text-xs text-stone-500 dark:text-stone-400">
              از {formatNumber(summary.total)} ردیف
            </span>
          </div>
        ) : (
          <p className="text-xs text-stone-500 dark:text-stone-400">
            {formatNumber(log.total)} ردیف در تاریخچه
          </p>
        )}

        {hasCounts && summary.total > 0 && (
          <div
            role="progressbar"
            aria-label="سهم ارسال‌شده"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={rate}
            className="h-2 w-full overflow-hidden rounded-full bg-stone-200 dark:bg-white/10"
          >
            <div
              className="h-full rounded-full bg-green-500 dark:bg-green-400 transition-all motion-reduce:transition-none"
              style={{ width: `${rate}%` }}
            />
          </div>
        )}

        {log.pending && !hasRows && (
          <p className="py-6 text-center text-sm text-stone-500 dark:text-stone-400">
            در حال دریافت تاریخچه...
          </p>
        )}

        {!log.pending && !!log.error && !hasRows && (
          <ErrorState
            compact
            error={log.error}
            message={loadErrorMessage(log.error, "دریافت تاریخچه ارسال انجام نشد")}
            onRetry={reload}
          />
        )}

        {!log.pending && !log.error && !hasRows && (
          <p className="py-6 text-center text-sm text-stone-500 dark:text-stone-400">
            هنوز پیامی برای این کمپین ارسال نشده است.
          </p>
        )}

        {hasRows && (
          <>
            {log.pending && (
              <p className="text-xs text-stone-500 dark:text-stone-400">
                در حال دریافت...
              </p>
            )}
            {/* Desktop table */}
            <div className="hidden sm:block overflow-x-auto rounded-xl border border-stone-200 dark:border-white/10">
              <table className="w-full text-sm text-right">
                <thead className="text-xs uppercase text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-white/10">
                  <tr>
                    <th className="px-3 py-2">گیرنده</th>
                    <th className="px-3 py-2">کانال</th>
                    <th className="px-3 py-2">وضعیت</th>
                    <th className="px-3 py-2 text-center">تلاش</th>
                    <th className="px-3 py-2">خطا</th>
                    <th className="px-3 py-2">زمان</th>
                  </tr>
                </thead>
                <tbody>
                  {log.items.map((row) => (
                    <tr
                      key={row._id}
                      className="border-b border-stone-100 dark:border-white/5 last:border-0 hover:bg-stone-50 dark:hover:bg-white/5 transition-colors motion-reduce:transition-none"
                    >
                      <td className="px-3 py-2 max-w-[12rem]">
                        {row.customerId ? (
                          <Link
                            href={`/dashboard/customers/${row.customerId}`}
                            dir="ltr"
                            className="block truncate text-ember-600 dark:text-ember-200 hover:underline transition-colors motion-reduce:transition-none"
                          >
                            {row.recipient || "—"}
                          </Link>
                        ) : (
                          <span
                            dir="ltr"
                            className="block truncate text-stone-600 dark:text-stone-300"
                          >
                            {row.recipient || "—"}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {channelLabel(row.channel)}
                      </td>
                      <td className="px-3 py-2">
                        <Badge tone={dispatchStatusTone(row.status)}>
                          {dispatchStatusLabel(row.status)}
                        </Badge>
                      </td>
                      <td className="px-3 py-2 text-center">
                        {formatNumber(row.attempts)}
                      </td>
                      <td className="px-3 py-2 max-w-[10rem]">
                        <span
                          dir="ltr"
                          className="block truncate text-xs text-stone-500 dark:text-stone-400"
                        >
                          {row.errorCode || "—"}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-xs whitespace-nowrap text-stone-500 dark:text-stone-400">
                        {formatFaDateTime(row.sentAt ?? row.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Phone cards */}
            <ul className="space-y-2 sm:hidden">
              {log.items.map((row) => (
                <li
                  key={row._id}
                  className="rounded-xl border border-stone-200 dark:border-white/10 p-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      dir="ltr"
                      className="min-w-0 truncate text-sm text-stone-700 dark:text-stone-200"
                    >
                      {row.recipient || "—"}
                    </span>
                    <Badge tone={dispatchStatusTone(row.status)}>
                      {dispatchStatusLabel(row.status)}
                    </Badge>
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-stone-500 dark:text-stone-400">
                    <span>{channelLabel(row.channel)}</span>
                    <span>تلاش: {formatNumber(row.attempts)}</span>
                    {row.errorCode && (
                      <span dir="ltr">خطا: {row.errorCode}</span>
                    )}
                    <span>{formatFaDateTime(row.sentAt ?? row.createdAt)}</span>
                  </div>
                </li>
              ))}
            </ul>

            <Pagination
              currentPage={safePage}
              totalPages={totalPages}
              onPageChange={setPage}
            />
          </>
        )}
      </div>
    </Modal>
  );
}
