"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Bell, Eye, RefreshCw, Search, Trash2 } from "lucide-react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  deleteMessage,
  getMessage,
  getMessages,
  getUnreadCount,
  updateMessage,
} from "@/store/messaging/action";
import { clearCurrent } from "@/store/messaging/messagingSlice";
import { MESSAGE_KIND_OPTIONS, messageKindLabel } from "@/features/messaging/schemas";
import { notifySuccess, notifyError } from "@/libs/toast";
import { getApiMessage } from "@/libs/api-errors";
import Modal from "@/components/Modal";
import ConfirmDialog from "@/components/ConfirmDialog";
import Pagination from "@/components/dashboard/Pagination";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import type { DsTone } from "@/libs/ds";

const PAGE_SIZE = 10;

const faDateTime = (iso?: string) =>
  !iso
    ? "—"
    : new Date(iso).toLocaleString("fa-IR", {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });

/** Local kind map: info → info, warning → warning, promotion → success. */
const messageKindToTone = (kind: string): DsTone =>
  kind === "warning" ? "warning" : kind === "promotion" ? "success" : "info";

/** Unread wants attention (danger), read settles to neutral. */
const readToTone = (isRead: boolean): DsTone =>
  isRead ? "neutral" : "danger";

type PageState = "loading" | "ready" | "error";

export default function MessagesPage() {
  const dispatch = useAppDispatch();
  const { items, total, pending, error, current } = useAppSelector(
    (s) => s.messaging,
  );

  const [kind, setKind] = useState("");
  const [readFilter, setReadFilter] = useState("");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageState, setPageState] = useState<PageState>("loading");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [marking, setMarking] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 400);
    return () => clearTimeout(t);
  }, [search]);

  const itemsEmptyRef = useRef(true);
  itemsEmptyRef.current = items.length === 0;

  const load = useCallback(() => {
    if (itemsEmptyRef.current) setPageState("loading");
    dispatch(
      getMessages({
        kind: kind || undefined,
        isRead: readFilter === "" ? undefined : readFilter === "read",
        search: debouncedSearch || undefined,
        page,
        limit: PAGE_SIZE,
      }),
    )
      .unwrap()
      .then(() => {
        setPageState("ready");
        // Forced: this refresh follows a read/delete and reconciles the badge,
        // so the unread-count TTL must not swallow it.
        dispatch(getUnreadCount(true));
      })
      .catch((err) => {
        if (itemsEmptyRef.current) setPageState("error");
        else notifyError(err, "بروزرسانی پیام‌ها انجام نشد");
      });
  }, [dispatch, kind, readFilter, debouncedSearch, page]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    setPage(1);
  }, [kind, readFilter, debouncedSearch]);

  useEffect(() => {
    if (selectedId) {
      dispatch(getMessage(selectedId))
        .unwrap()
        .catch((err) => {
          notifyError(err, "دریافت جزئیات پیام انجام نشد");
          setSelectedId(null);
        });
    } else {
      dispatch(clearCurrent());
    }
  }, [dispatch, selectedId]);

  const markRead = (id: string, isRead: boolean) => {
    setMarking(true);
    dispatch(updateMessage({ messageId: id, isRead }))
      .unwrap()
      .then((res) => {
        notifySuccess(res.message, isRead ? "خوانده شد" : "خوانده‌نشده شد");
        load();
        if (selectedId === id) {
          dispatch(getMessage(id))
            .unwrap()
            .catch((err) => notifyError(err, "دریافت جزئیات پیام انجام نشد"));
        }
      })
      .catch((err) => notifyError(err, "تغییر وضعیت پیام انجام نشد"))
      .finally(() => setMarking(false));
  };

  const confirmDelete = () => {
    if (!deleteId) return;
    dispatch(deleteMessage(deleteId))
      .unwrap()
      .then((res) => {
        notifySuccess(res.message, "پیام حذف شد");
        if (selectedId === deleteId) setSelectedId(null);
        load();
      })
      .catch((err) => notifyError(err, "حذف پیام انجام نشد"))
      .finally(() => setDeleteId(null));
  };

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <>
      <ConfirmDialog
        isOpen={!!deleteId}
        title="حذف پیام"
        description="این پیام حذف شود؟ این عمل قابل بازگشت نیست."
        confirmText="بله، حذف کن"
        cancelText="انصراف"
        pending={pending}
        onConfirm={confirmDelete}
        onCancel={() => setDeleteId(null)}
      />
      <Modal
        isOpen={!!selectedId}
        onClose={() => setSelectedId(null)}
        title="جزئیات پیام"
        maxWidth="max-w-2xl"
      >
        {!current ? (
          <p className="text-sm text-center text-stone-500 dark:text-stone-400">
            در حال دریافت جزئیات...
          </p>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={messageKindToTone(current.kind)}>
                {messageKindLabel(current.kind)}
              </Badge>
              <Badge tone={readToTone(current.isRead)}>
                {current.isRead ? "خوانده‌شده" : "خوانده‌نشده"}
              </Badge>
              <span className="text-xs text-stone-500 dark:text-stone-400 ms-auto">
                {faDateTime(current.createdAt)}
              </span>
            </div>
            <h3 className="text-lg font-semibold text-stone-900 dark:text-stone-100">
              {current.title}
            </h3>
            <p className="text-sm text-stone-700 dark:text-stone-200 leading-relaxed bg-stone-50 dark:bg-white/5 border border-stone-200 dark:border-white/10 rounded-xl p-4">
              {current.body}
            </p>
            <div className="flex flex-wrap gap-2 justify-end">
              <Button
                type="button"
                size="sm"
                onClick={() => markRead(current.id, !current.isRead)}
                disabled={marking}
              >
                {marking
                  ? "لطفا صبر کنید..."
                  : current.isRead
                    ? "خوانده‌نشده کن"
                    : "خوانده شد"}
              </Button>
              <button
                type="button"
                onClick={() => setDeleteId(current.id)}
                disabled={marking}
                className="px-4 py-1.5 text-sm rounded-xl border border-red-300 dark:border-red-500/30 text-red-600 dark:text-red-400 hover:bg-red-500/10 transition motion-reduce:transition-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                حذف پیام
              </button>
            </div>
          </div>
        )}
      </Modal>

      <div className="space-y-6">
        <Card>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
            <h1 className="text-lg font-bold text-stone-900 dark:text-stone-100 flex items-center gap-2">
              <Bell size={20} className="text-ember-600 dark:text-ember-200" />
              پیام‌ها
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
                placeholder="جستجو در عنوان و متن..."
                aria-label="جستجوی پیام‌ها"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-4 pr-10 py-2 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none text-sm text-stone-800 dark:text-stone-100"
              />
            </div>
            <select
              value={kind}
              onChange={(e) => setKind(e.target.value)}
              className="w-full sm:w-44 py-2 px-3 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none text-sm text-stone-800 dark:text-stone-100"
              aria-label="فیلتر نوع پیام"
            >
              <option value="">همه انواع</option>
              {MESSAGE_KIND_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
            <select
              value={readFilter}
              onChange={(e) => setReadFilter(e.target.value)}
              className="w-full sm:w-44 py-2 px-3 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none text-sm text-stone-800 dark:text-stone-100"
              aria-label="فیلتر خوانده‌شده"
            >
              <option value="">همه پیام‌ها</option>
              <option value="unread">خوانده‌نشده</option>
              <option value="read">خوانده‌شده</option>
            </select>
          </div>

          {pageState === "loading" ? (
            <p className="text-center py-10 text-sm text-stone-500 dark:text-stone-400">
              در حال دریافت...
            </p>
          ) : pageState === "error" ? (
            <div className="text-center py-10 space-y-3">
              <p className="text-sm text-red-600 dark:text-red-400">
                {error ? getApiMessage(error, "دریافت پیام‌ها انجام نشد") : "دریافت پیام‌ها انجام نشد"}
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
                    <th className="px-4 py-3">عنوان</th>
                    <th className="px-4 py-3 text-center">نوع</th>
                    <th className="px-4 py-3 text-center">وضعیت</th>
                    <th className="px-4 py-3 text-center">زمان</th>
                    <th className="px-4 py-3 text-center">اکشن</th>
                  </tr>
                </thead>
                <tbody>
                  {items.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="text-center py-6 text-stone-500 dark:text-stone-400">
                        پیامی پیدا نشد
                      </td>
                    </tr>
                  ) : (
                    items.map((msg) => (
                      <tr
                        key={msg.id}
                        className={`border-b border-stone-100 dark:border-white/5 hover:bg-stone-50 dark:hover:bg-white/5 transition-colors motion-reduce:transition-none ${msg.isRead ? "" : "font-semibold"}`}
                      >
                        <td className="px-4 py-3 max-w-xs">
                          <span className="block truncate text-stone-900 dark:text-stone-100">
                            {msg.title}
                          </span>
                          <span className="block text-xs text-stone-500 dark:text-stone-400 truncate">
                            {msg.body}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-center">
                          <Badge tone={messageKindToTone(msg.kind)}>
                            {messageKindLabel(msg.kind)}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-center">
                          <Badge tone={readToTone(msg.isRead)}>
                            {msg.isRead ? "خوانده‌شده" : "خوانده‌نشده"}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-center text-stone-600 dark:text-stone-300 whitespace-nowrap">
                          {faDateTime(msg.createdAt)}
                        </td>
                        <td className="px-4 py-3 text-center">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setSelectedId(msg.id)}
                              title="مشاهده"
                              aria-label="مشاهده پیام"
                              className="p-2 rounded-lg hover:bg-ember-500/10 text-ember-600 dark:text-ember-200 transition motion-reduce:transition-none cursor-pointer"
                            >
                              <Eye size={18} />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteId(msg.id)}
                              title="حذف"
                              aria-label="حذف پیام"
                              className="p-2 rounded-lg hover:bg-red-500/10 text-red-600 dark:text-red-400 transition motion-reduce:transition-none cursor-pointer"
                            >
                              <Trash2 size={18} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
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
