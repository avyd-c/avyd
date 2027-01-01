"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Eye,
  MessageSquareWarning,
  RefreshCw,
  Search,
  Send,
} from "lucide-react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  getComplaint,
  getComplaints,
  notifyComplaint,
  updateComplaint,
} from "@/store/complaint/action";
import { clearCurrent } from "@/store/complaint/complaintSlice";
import {
  COMPLAINT_STATUS_OPTIONS,
  COMPLAINT_TYPE_OPTIONS,
  complaintAllowedNext,
  complaintStatusActionLabel,
  complaintStatusLabel,
  complaintTypeLabel,
  type ComplaintNotification,
} from "@/features/complaint/schemas";
import { COMPLAINTS_SEARCH_STORAGE_KEY } from "@/features/customer/detail";
import { notifySuccess, notifyError, notifyWarning } from "@/libs/toast";
import { formatFaDateTime } from "@/features/order/constants";
import { notifyOutcome } from "@/features/complaint/notify-outcome";
import { getApiMessage } from "@/libs/api-errors";
import Modal from "@/components/Modal";
import ConfirmDialog from "@/components/ConfirmDialog";
import Pagination from "@/components/dashboard/Pagination";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import type { DsTone } from "@/libs/ds";

const PAGE_SIZE = 10;

/** Local complaint-status map: new → info, in_review → warning, resolved → success, rejected → danger. */
const complaintStatusToTone = (status: string): DsTone => {
  switch (status) {
    case "new":
      return "info";
    case "in_review":
      return "warning";
    case "resolved":
      return "success";
    case "rejected":
      return "danger";
    default:
      return "info";
  }
};

type PageState = "loading" | "ready" | "error";

export default function ComplaintsPage() {
  const dispatch = useAppDispatch();
  const { items, total, pending, error, current } = useAppSelector(
    (s) => s.complaint,
  );

  const [status, setStatus] = useState("");
  const [type, setType] = useState("");
  // A customer profile lands here pre-searched by phone — handed over via
  // session storage (never the URL). Read + removed once below as the
  // initial search; the effect (not the initializer) reads it so server
  // and first client paint agree.
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  useEffect(() => {
    try {
      const handedOff = window.sessionStorage.getItem(
        COMPLAINTS_SEARCH_STORAGE_KEY,
      );
      window.sessionStorage.removeItem(COMPLAINTS_SEARCH_STORAGE_KEY);
      if (handedOff) {
        setSearch(handedOff);
        setDebouncedSearch(handedOff);
      }
    } catch {
      // Storage unavailable: land unfiltered.
    }
  }, []);
  const [page, setPage] = useState(1);
  const [pageState, setPageState] = useState<PageState>("loading");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [reply, setReply] = useState("");
  const [savingReply, setSavingReply] = useState(false);
  const [changingStatus, setChangingStatus] = useState<string | null>(null);
  const [notifying, setNotifying] = useState(false);
  const [confirmReject, setConfirmReject] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 400);
    return () => clearTimeout(t);
  }, [search]);

  // Whether the list is currently empty, mirrored into a ref so the `load`
  // callback can decide between a full-page state and a toast without
  // taking `items` as a dependency (which would refetch on every list write).
  const itemsEmptyRef = useRef(true);
  itemsEmptyRef.current = items.length === 0;

  const load = useCallback(() => {
    if (itemsEmptyRef.current) setPageState("loading");
    dispatch(
      getComplaints({
        status: status || undefined,
        type: type || undefined,
        search: debouncedSearch || undefined,
        page,
        limit: PAGE_SIZE,
      }),
    )
      .unwrap()
      .then(() => setPageState("ready"))
      .catch((err) => {
        // A failed refresh over existing rows is a toast; a failed first
        // paint is the error panel.
        if (itemsEmptyRef.current) setPageState("error");
        else notifyError(err, "بروزرسانی شکایت‌ها انجام نشد");
      });
  }, [dispatch, status, type, debouncedSearch, page]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    setPage(1);
  }, [status, type, debouncedSearch]);

  useEffect(() => {
    if (selectedId) {
      dispatch(getComplaint(selectedId))
        .unwrap()
        .catch((err) => {
          notifyError(err, "دریافت جزئیات شکایت انجام نشد");
          setSelectedId(null);
        });
    } else {
      dispatch(clearCurrent());
      setReply("");
      setConfirmReject(false);
    }
  }, [dispatch, selectedId]);

  useEffect(() => {
    setReply(current?.reply ?? "");
  }, [selectedId, current?.reply]);

  const refreshDetailAndList = useCallback(() => {
    if (selectedId) {
      dispatch(getComplaint(selectedId))
        .unwrap()
        .catch((err) => notifyError(err, "دریافت جزئیات شکایت انجام نشد"));
    }
    load();
  }, [dispatch, selectedId, load]);

  const saveReply = () => {
    if (!current || savingReply) return;
    const trimmed = reply.trim();
    if (!trimmed || trimmed === (current.reply ?? "")) return;
    setSavingReply(true);
    dispatch(
      updateComplaint({ complaintId: current.id, reply: trimmed }),
    )
      .unwrap()
      .then((res) => {
        notifySuccess(res.message, "پاسخ ثبت شد");
        refreshDetailAndList();
      })
      .catch((err) => notifyError(err, "ثبت پاسخ انجام نشد"))
      .finally(() => setSavingReply(false));
  };

  const changeStatus = (to: string) => {
    if (!current || changingStatus) return;
    setChangingStatus(to);
    dispatch(updateComplaint({ complaintId: current.id, status: to as "new" | "in_review" | "resolved" | "rejected" }))
      .unwrap()
      .then((res) => {
        notifySuccess(res.message, "وضعیت شکایت به‌روزرسانی شد");
        refreshDetailAndList();
      })
      .catch((err) => notifyError(err, "تغییر وضعیت انجام نشد"))
      .finally(() => {
        setChangingStatus(null);
        setConfirmReject(false);
      });
  };

  const notifyCustomer = () => {
    if (!current || notifying) return;
    if (!current.reply?.trim()) {
      notifyWarning("برای اطلاع‌رسانی ابتدا پاسخ را ثبت کنید.");
      return;
    }
    setNotifying(true);
    dispatch(notifyComplaint({ complaintId: current.id }))
      .unwrap()
      .then((res) => {
        const outcome = notifyOutcome(
          res.data as ComplaintNotification | null,
        );
        if (outcome.kind === "sent") {
          const channel = outcome.channel === "email" ? "ایمیل" : "پیامک";
          notifySuccess(
            res.message
              ? `${res.message} (${channel})`
              : `اطلاع‌رسانی از طریق ${channel} انجام شد`,
          );
        } else if (outcome.kind === "not-notified") {
          // Delivery failed but the reply is already saved: this is a
          // warning with a retry, never an error that implies data loss.
          notifyWarning(
            res.message ||
              "ارسال اطلاع‌رسانی انجام نشد؛ پاسخ شما ذخیره شده است.",
          );
        } else {
          notifyError(undefined, "ارسال اطلاع‌رسانی انجام نشد");
        }
      })
      .catch((err) => notifyError(err, "ارسال اطلاع‌رسانی انجام نشد"))
      .finally(() => setNotifying(false));
  };

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const next = current ? complaintAllowedNext[current.status] ?? [] : [];
  const replyDirty =
    !!current && reply.trim() !== "" && reply.trim() !== (current.reply ?? "");
  // Notifying sends the *saved* reply, not the draft: a dirty box would send
  // an older answer than the one on screen.
  const savedReply = current?.reply?.trim() ?? "";
  const canNotify = savedReply !== "" && !replyDirty;
  const detailBusy = savingReply || changingStatus !== null || notifying;

  const closeDetail = () => {
    setSelectedId(null);
  };

  return (
    <>
      <ConfirmDialog
        isOpen={confirmReject}
        title="رد شکایت"
        description="این شکایت رد شود؟ پس از رد، شکایت بسته می‌شود و دیگر نمی‌توان وضعیت آن را تغییر داد."
        confirmText="بله، رد کن"
        cancelText="انصراف"
        pending={changingStatus !== null}
        tone="default"
        onConfirm={() => changeStatus("rejected")}
        onCancel={() => setConfirmReject(false)}
      />
      <Modal
        isOpen={!!selectedId}
        onClose={closeDetail}
        title="جزئیات شکایت"
        maxWidth="max-w-2xl"
      >
        {!current ? (
          <p className="text-sm text-center text-stone-500 dark:text-stone-400">
            در حال دریافت جزئیات...
          </p>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={complaintStatusToTone(current.status)}>
                {complaintStatusLabel(current.status)}
              </Badge>
              <Badge tone="neutral">{complaintTypeLabel(current.type)}</Badge>
              <span className="text-xs text-stone-500 dark:text-stone-400 ms-auto">
                {formatFaDateTime(current.createdAt, { monthName: true })}
              </span>
            </div>

            <p className="text-sm text-stone-700 dark:text-stone-200 leading-relaxed bg-stone-50 dark:bg-white/5 border border-stone-200 dark:border-white/10 rounded-xl p-4">
              {current.text}
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <p className="text-stone-600 dark:text-stone-300">
                راه ارتباطی:{" "}
                <span className="font-medium text-stone-900 dark:text-stone-100">
                  {current.contact || "—"}
                </span>
              </p>
              <p className="text-stone-600 dark:text-stone-300">
                منو:{" "}
                <span dir="ltr" className="font-mono text-stone-900 dark:text-stone-100">
                  {current.slug}
                </span>
              </p>
              {current.orderId && (
                <p className="text-stone-600 dark:text-stone-300 sm:col-span-2">
                  سفارش مرتبط:{" "}
                  <span dir="ltr" className="font-mono text-stone-900 dark:text-stone-100">
                    {current.orderId}
                  </span>
                </p>
              )}
            </div>

            <div className="flex flex-col space-y-1">
              <label
                htmlFor="complaint-reply"
                className="text-sm font-medium text-stone-700 dark:text-stone-300"
              >
                پاسخ به مشتری
              </label>
              <textarea
                id="complaint-reply"
                rows={4}
                maxLength={2000}
                value={reply}
                onChange={(e) => setReply(e.target.value)}
                placeholder="پاسخ خود را بنویسید..."
                className="w-full py-2 px-3 rounded-lg border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none transition motion-reduce:transition-none text-sm text-stone-800 dark:text-stone-100"
              />
              <p className="text-xs text-stone-500 dark:text-stone-400">
                حداکثر ۲۰۰۰ حرف
              </p>
            </div>

            <div className="flex flex-wrap gap-2 justify-end">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={notifyCustomer}
                disabled={!canNotify || detailBusy}
                title={
                  !savedReply
                    ? "ابتدا پاسخ را ثبت کنید"
                    : replyDirty
                      ? "ابتدا پاسخ را ذخیره کنید"
                      : undefined
                }
              >
                <Send size={14} className="me-1" />
                {notifying ? "لطفا صبر کنید..." : "اطلاع به مشتری"}
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={saveReply}
                disabled={!replyDirty || detailBusy}
              >
                {savingReply ? "لطفا صبر کنید..." : "ثبت پاسخ"}
              </Button>
              {next.map((to) =>
                to === "rejected" ? (
                  <button
                    key={to}
                    type="button"
                    onClick={() => setConfirmReject(true)}
                    disabled={detailBusy}
                    className="px-4 py-1.5 text-sm rounded-xl border border-red-300 dark:border-red-500/30 text-red-600 dark:text-red-400 hover:bg-red-500/10 transition motion-reduce:transition-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {complaintStatusActionLabel[to]}
                  </button>
                ) : (
                  <Button
                    key={to}
                    type="button"
                    size="sm"
                    onClick={() => changeStatus(to)}
                    disabled={detailBusy}
                  >
                    {changingStatus === to
                      ? "لطفا صبر کنید..."
                      : complaintStatusActionLabel[to]}
                  </Button>
                ),
              )}
            </div>
          </div>
        )}
      </Modal>

      <div className="space-y-6">
        <Card>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
            <h1 className="text-lg font-bold text-stone-900 dark:text-stone-100 flex items-center gap-2">
              <MessageSquareWarning size={20} className="text-ember-600 dark:text-ember-200" />
              شکایت‌ها
            </h1>
            <button
              type="button"
              onClick={load}
              disabled={pending}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-700 dark:text-stone-300 hover:border-ember-500 transition motion-reduce:transition-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <RefreshCw size={16} className={pending ? "animate-spin" : ""} />
              بروزرسانی
            </button>
          </div>

          <div className="flex flex-wrap gap-2 mb-4">
            <div className="relative w-full sm:w-auto sm:flex-1 sm:min-w-52">
              <Search
                size={18}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 dark:text-stone-500"
              />
              <input
                type="text"
                placeholder="جستجو در متن یا راه ارتباطی..."
                aria-label="جستجوی شکایت‌ها"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-4 pr-10 py-2 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none text-sm text-stone-800 dark:text-stone-100"
              />
            </div>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="w-full sm:w-44 py-2 px-3 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none text-sm text-stone-800 dark:text-stone-100"
              aria-label="فیلتر وضعیت"
            >
              <option value="">همه وضعیت‌ها</option>
              {COMPLAINT_STATUS_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
            <select
              value={type}
              onChange={(e) => setType(e.target.value)}
              className="w-full sm:w-44 py-2 px-3 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none text-sm text-stone-800 dark:text-stone-100"
              aria-label="فیلتر نوع شکایت"
            >
              <option value="">همه انواع</option>
              {COMPLAINT_TYPE_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {pageState === "loading" ? (
            <p className="text-center py-10 text-sm text-stone-500 dark:text-stone-400">
              در حال دریافت...
            </p>
          ) : pageState === "error" ? (
            <div className="text-center py-10 space-y-3">
              <p className="text-sm text-red-600 dark:text-red-400">
                {error ? getApiMessage(error, "دریافت شکایت‌ها انجام نشد") : "دریافت شکایت‌ها انجام نشد"}
              </p>
              <Button type="button" size="sm" onClick={load}>
                تلاش مجدد
              </Button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-right">
                <thead className="text-xs uppercase text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-white/10">
                  <tr>
                    <th className="px-4 py-3">متن</th>
                    <th className="px-4 py-3 text-center">نوع</th>
                    <th className="px-4 py-3 text-center">وضعیت</th>
                    <th className="px-4 py-3 text-center">زمان</th>
                    <th className="px-4 py-3 text-center">اکشن</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((complaint) => (
                    <tr
                      key={complaint.id}
                      className="border-b border-stone-100 dark:border-white/5 hover:bg-stone-50 dark:hover:bg-white/5 transition-colors motion-reduce:transition-none"
                    >
                      <td className="px-4 py-3 max-w-xs">
                        <span className="block truncate text-stone-900 dark:text-stone-100">
                          {complaint.text}
                        </span>
                        {complaint.contact && (
                          <span className="block text-xs text-stone-500 dark:text-stone-400 truncate">
                            {complaint.contact}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <Badge tone="neutral">
                          {complaintTypeLabel(complaint.type)}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-center">
                        <Badge tone={complaintStatusToTone(complaint.status)}>
                          {complaintStatusLabel(complaint.status)}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-center text-xs text-stone-500 dark:text-stone-400 whitespace-nowrap">
                        {formatFaDateTime(complaint.createdAt, { monthName: true })}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex justify-center">
                          <button
                            type="button"
                            onClick={() => setSelectedId(complaint.id)}
                            className="p-2 rounded-lg hover:bg-ember-500/10 text-ember-600 dark:text-ember-200 transition motion-reduce:transition-none cursor-pointer"
                            aria-label="مشاهده جزئیات شکایت"
                            title="جزئیات"
                          >
                            <Eye size={18} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {items.length === 0 && (
                    <tr>
                      <td
                        colSpan={5}
                        className="text-center py-6 text-stone-500 dark:text-stone-400"
                      >
                        شکایتی پیدا نشد
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
              <Pagination
                currentPage={page}
                totalPages={totalPages}
                onPageChange={setPage}
              />
            </div>
          )}
        </Card>
      </div>
    </>
  );
}
