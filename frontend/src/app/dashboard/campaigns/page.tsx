"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Eye,
  History,
  Megaphone,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { deleteCampaign, getCampaigns } from "@/store/campaign/action";
import {
  CAMPAIGN_PAGE_SIZE,
  buildCampaignListQuery,
  campaignListView,
  campaignPageInfo,
} from "@/features/campaign/list";
import {
  CAMPAIGN_CHANNELS,
  CAMPAIGN_STATUSES,
  type CampaignChannel,
  type CampaignStatus,
  type CampaignType,
} from "@/features/campaign/types";
import {
  CAMPAIGN_CHANNEL_LABELS,
  CAMPAIGN_STATUS_LABELS,
  campaignStatusLabel,
  campaignStatusTone,
  channelLabel,
  segmentLabel,
} from "@/features/campaign/labels";
import {
  canDeleteCampaign,
  canEditCampaign,
} from "@/features/campaign/schedule";
import { CampaignForm } from "@/features/campaign/forms/CampaignForm";
import { CampaignPreviewModal } from "@/features/campaign/components/CampaignPreviewModal";
import { CampaignDispatchLogModal } from "@/features/campaign/components/CampaignDispatchLogModal";
import { formatFaDateTime } from "@/features/order/constants";
import { formatNumber } from "@/libs/price";
import { notifyError, notifySuccess } from "@/libs/toast";
import ConfirmDialog from "@/components/ConfirmDialog";
import Modal from "@/components/Modal";
import Pagination from "@/components/dashboard/Pagination";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { Badge } from "@/components/Badge";
import { ErrorState, StaleNotice } from "@/components/ErrorState";

const rowIconButton =
  "p-2 rounded-lg text-ember-600 dark:text-ember-200 hover:bg-ember-500/10 transition motion-reduce:transition-none cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed";
const rowDangerButton =
  "p-2 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-500/10 transition motion-reduce:transition-none cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed";

/** The one date a row has to show, with its meaning. */
function campaignTimeLabel(campaign: CampaignType): string {
  if (campaign.scheduledAt) {
    return `زمان‌بندی: ${formatFaDateTime(campaign.scheduledAt)}`;
  }
  if (campaign.sentAt) return `ارسال: ${formatFaDateTime(campaign.sentAt)}`;
  if (campaign.createdAt) return `ایجاد: ${formatFaDateTime(campaign.createdAt)}`;
  return "—";
}

export default function CampaignsPage() {
  const dispatch = useAppDispatch();
  const campaign = useAppSelector((state) => state.campaign);
  const role = useAppSelector((state) => state.user.user?.role);
  // Every backend campaign route is @Roles('user','admin'); an employee token
  // is refused, so no write control is offered to one.
  const canManage = role === "user" || role === "admin";

  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<CampaignStatus | "">("");
  const [channel, setChannel] = useState<CampaignChannel | "">("");
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [historyId, setHistoryId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CampaignType | null>(null);
  // Before the first request settles there are no rows and no error, which
  // must read as loading, not as «کمپینی پیدا نشد».
  const [requested, setRequested] = useState(() => campaign.items.length > 0);

  const load = useCallback(() => {
    setRequested(true);
    dispatch(
      getCampaigns(
        buildCampaignListQuery({
          page,
          limit: CAMPAIGN_PAGE_SIZE,
          status: status || null,
          channel: channel || null,
        }),
      ),
    );
  }, [dispatch, page, status, channel]);

  useEffect(() => {
    load();
  }, [load]);

  const { totalPages, safePage } = campaignPageInfo(
    campaign.total,
    page,
    CAMPAIGN_PAGE_SIZE,
  );
  useEffect(() => {
    if (page !== safePage) setPage(safePage);
  }, [page, safePage]);

  // One decision for loading / empty / error / stale (#100/#124). The raw
  // rejection is passed, not RTK's SerializedError: only the envelope keeps the
  // server's Persian message and statusCode.
  const view = campaignListView({
    pending: campaign.pending || !requested,
    error: campaign.lastError,
    count: campaign.items.length,
  });

  // The modals derive the campaign from the list, so a schedule upsert or a
  // send status change repaints them without closing.
  const editing =
    (editingId &&
      campaign.items.find((item) => item._id === editingId)) ||
    null;
  const previewTarget =
    (previewId && campaign.items.find((item) => item._id === previewId)) ||
    null;
  const historyTarget =
    (historyId && campaign.items.find((item) => item._id === historyId)) ||
    null;

  const closeForm = () => {
    setFormOpen(false);
    setEditingId(null);
  };

  const confirmDelete = () => {
    if (!deleteTarget) return;
    dispatch(deleteCampaign(deleteTarget._id))
      .unwrap()
      .then((res) => {
        notifySuccess(res.message, "کمپین حذف شد");
        load();
      })
      .catch((err) => notifyError(err, "حذف کمپین انجام نشد"))
      .finally(() => setDeleteTarget(null));
  };

  const actions = (item: CampaignType) => (
    <div className="flex justify-center gap-1">
      <button
        type="button"
        className={rowIconButton}
        onClick={() => setPreviewId(item._id)}
        aria-label={`پیش‌نمایش و ارسال ${item.name}`}
        title="پیش‌نمایش و ارسال"
      >
        <Eye size={18} />
      </button>
      <button
        type="button"
        className={rowIconButton}
        onClick={() => setHistoryId(item._id)}
        aria-label={`تاریخچه ارسال ${item.name}`}
        title="تاریخچه ارسال"
      >
        <History size={18} />
      </button>
      {canManage && (
        <button
          type="button"
          className={rowIconButton}
          onClick={() => setEditingId(item._id)}
          disabled={!canEditCampaign(item.status)}
          aria-label={`ویرایش ${item.name}`}
          title={
            canEditCampaign(item.status)
              ? "ویرایش"
              : "کمپین در حال ارسال یا ارسال‌شده قابل ویرایش نیست"
          }
        >
          <Pencil size={18} />
        </button>
      )}
      {canManage && (
        <button
          type="button"
          className={rowDangerButton}
          onClick={() => setDeleteTarget(item)}
          disabled={!canDeleteCampaign(item.status)}
          aria-label={`حذف ${item.name}`}
          title={
            canDeleteCampaign(item.status)
              ? "حذف"
              : "کمپین در حال ارسال یا ارسال‌شده حذف نمی‌شود"
          }
        >
          <Trash2 size={18} />
        </button>
      )}
    </div>
  );

  const meta = (item: CampaignType) => (
    <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500 dark:text-stone-400">
      <span>{channelLabel(item.channel)}</span>
      <span aria-hidden="true">·</span>
      <span>{segmentLabel(item.segment)}</span>
      <Badge tone={campaignStatusTone(item.status)}>
        {campaignStatusLabel(item.status)}
      </Badge>
    </div>
  );

  return (
    <>
      <ConfirmDialog
        isOpen={!!deleteTarget}
        title="حذف کمپین"
        description={`«${deleteTarget?.name ?? ""}» حذف شود؟ تاریخچه ارسال و ردیف‌های آن هم حذف می‌شوند و این عملیات قابل بازگشت نیست.`}
        confirmText="بله، حذف کن"
        cancelText="لغو"
        pending={campaign.pending}
        onConfirm={confirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      <Modal
        isOpen={formOpen || !!editing}
        onClose={closeForm}
        title={editing ? "ویرایش کمپین" : "کمپین جدید"}
        maxWidth="max-w-lg"
        mobileSheet
      >
        <CampaignForm
          campaign={editing ?? undefined}
          onDone={() => {
            closeForm();
            load();
          }}
        />
      </Modal>

      {previewTarget && (
        <CampaignPreviewModal
          campaign={previewTarget}
          onClose={() => setPreviewId(null)}
          onSent={load}
        />
      )}

      {historyTarget && (
        <CampaignDispatchLogModal
          campaign={historyTarget}
          onClose={() => setHistoryId(null)}
        />
      )}

      <div className="space-y-6">
        <Card>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
            <div className="min-w-0">
              <h1 className="text-lg font-bold text-stone-900 dark:text-stone-100 flex items-center gap-2">
                <Megaphone
                  size={20}
                  className="text-ember-600 dark:text-ember-200"
                />
                کمپین‌های بازاریابی
              </h1>
              <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
                {campaign.filters.status || campaign.filters.channel
                  ? `${formatNumber(campaign.total)} کمپین با فیلتر فعلی`
                  : `${formatNumber(campaign.total)} کمپین ثبت شده`}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={load}
                disabled={campaign.pending}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-700 dark:text-stone-300 hover:border-ember-500 transition motion-reduce:transition-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <RefreshCw
                  size={16}
                  className={campaign.pending ? "animate-spin" : ""}
                />
                بروزرسانی
              </button>
              {canManage ? (
                <Button
                  type="button"
                  size="sm"
                  className="gap-2"
                  onClick={() => setFormOpen(true)}
                >
                  <Plus size={18} />
                  کمپین جدید
                </Button>
              ) : (
                <span className="text-xs text-stone-500 dark:text-stone-400">
                  دسترسی شما فقط مشاهده است
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap gap-2 mb-4">
            <select
              aria-label="فیلتر وضعیت"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value as CampaignStatus | "");
                setPage(1);
              }}
              className="w-full sm:w-44 py-2 px-3 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-800 dark:text-stone-100 focus:ring-2 focus:ring-ember-500 focus:outline-none cursor-pointer"
            >
              <option value="">همه وضعیت‌ها</option>
              {CAMPAIGN_STATUSES.map((value) => (
                <option key={value} value={value}>
                  {CAMPAIGN_STATUS_LABELS[value]}
                </option>
              ))}
            </select>
            <select
              aria-label="فیلتر کانال"
              value={channel}
              onChange={(e) => {
                setChannel(e.target.value as CampaignChannel | "");
                setPage(1);
              }}
              className="w-full sm:w-44 py-2 px-3 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-800 dark:text-stone-100 focus:ring-2 focus:ring-ember-500 focus:outline-none cursor-pointer"
            >
              <option value="">همه کانال‌ها</option>
              {CAMPAIGN_CHANNELS.map((value) => (
                <option key={value} value={value}>
                  {CAMPAIGN_CHANNEL_LABELS[value]}
                </option>
              ))}
            </select>
          </div>

          {view.state === "stale" && (
            <div className="mb-4">
              <StaleNotice onRetry={load} />
            </div>
          )}

          {/* Desktop table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm text-right">
              <thead className="text-xs uppercase text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-white/10">
                <tr>
                  <th className="px-4 py-3">کمپین</th>
                  <th className="px-4 py-3">کانال و بخش</th>
                  <th className="px-4 py-3 text-center">زمان</th>
                  <th className="px-4 py-3 text-center">اکشن</th>
                </tr>
              </thead>
              <tbody>
                {campaign.items.map((item) => (
                  <tr
                    key={item._id}
                    className="border-b border-stone-100 dark:border-white/5 hover:bg-stone-50 dark:hover:bg-white/5 transition-colors motion-reduce:transition-none"
                  >
                    <td className="px-4 py-3 max-w-xs">
                      <button
                        type="button"
                        onClick={() => setPreviewId(item._id)}
                        className="block max-w-full truncate text-right font-medium text-stone-900 dark:text-stone-100 hover:text-ember-600 dark:hover:text-ember-200 transition motion-reduce:transition-none cursor-pointer"
                      >
                        {item.name || "بدون نام"}
                      </button>
                      <span className="block truncate text-xs text-stone-500 dark:text-stone-400">
                        {item.body}
                      </span>
                    </td>
                    <td className="px-4 py-3">{meta(item)}</td>
                    <td className="px-4 py-3 text-center text-xs text-stone-500 dark:text-stone-400 whitespace-nowrap">
                      {campaignTimeLabel(item)}
                    </td>
                    <td className="px-4 py-3">{actions(item)}</td>
                  </tr>
                ))}

                {campaign.items.length === 0 && (
                  <tr>
                    <td
                      colSpan={4}
                      className="text-center py-6 text-stone-500 dark:text-stone-400"
                    >
                      {view.state === "loading" ? (
                        "در حال دریافت..."
                      ) : view.state === "error" ? (
                        <ErrorState
                          compact
                          error={campaign.lastError}
                          message={view.message ?? "دریافت کمپین‌ها انجام نشد"}
                          onRetry={load}
                        />
                      ) : (
                        "کمپینی پیدا نشد"
                      )}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Phone cards */}
          <div className="md:hidden space-y-3">
            {campaign.items.map((item) => (
              <div
                key={item._id}
                className="rounded-xl border border-stone-200 dark:border-white/10 p-3 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setPreviewId(item._id)}
                    className="min-w-0 flex-1 truncate text-right font-medium text-stone-900 dark:text-stone-100 cursor-pointer"
                  >
                    {item.name || "بدون نام"}
                  </button>
                  <Badge tone={campaignStatusTone(item.status)}>
                    {campaignStatusLabel(item.status)}
                  </Badge>
                </div>
                <p className="line-clamp-2 text-xs text-stone-500 dark:text-stone-400">
                  {item.body}
                </p>
                <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500 dark:text-stone-400">
                  <span>{channelLabel(item.channel)}</span>
                  <span aria-hidden="true">·</span>
                  <span>{segmentLabel(item.segment)}</span>
                </div>
                <p className="text-xs text-stone-500 dark:text-stone-400">
                  {campaignTimeLabel(item)}
                </p>
                <div className="border-t border-stone-100 dark:border-white/5 pt-1">
                  {actions(item)}
                </div>
              </div>
            ))}

            {campaign.items.length === 0 && (
              <div className="py-6 text-center text-sm text-stone-500 dark:text-stone-400">
                {view.state === "loading" ? (
                  "در حال دریافت..."
                ) : view.state === "error" ? (
                  <ErrorState
                    compact
                    error={campaign.lastError}
                    message={view.message ?? "دریافت کمپین‌ها انجام نشد"}
                    onRetry={load}
                  />
                ) : (
                  "کمپینی پیدا نشد"
                )}
              </div>
            )}
          </div>

          <Pagination
            currentPage={safePage}
            totalPages={totalPages}
            onPageChange={setPage}
          />
        </Card>
      </div>
    </>
  );
}
