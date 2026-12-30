"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CalendarDays,
  Edit,
  Plus,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  deleteReservation,
  deleteWaitlistEntry,
  getReservations,
  getTables,
  getWaitlist,
  updateWaitlistEntry,
} from "@/store/tables/action";
import { formatNumber } from "@/libs/price";
import { notifyError, notifySuccess } from "@/libs/toast";
import ConfirmDialog from "@/components/ConfirmDialog";
import Modal from "@/components/Modal";
import Pagination from "@/components/dashboard/Pagination";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { ErrorState, StaleNotice } from "@/components/ErrorState";
import { JalaliDateInput } from "@/components/forms/fields/JalaliDateInput";
import { classifyLoad, loadErrorMessage } from "@/features/dashboard/load-state";
import { formatFaDateTime } from "@/features/order/constants";
import { filterByDayRange } from "@/features/tables/datetime";
import {
  nextWaitlistStatuses,
  reservationStatusLabel,
  reservationStatusTone,
  waitlistStatusLabel,
  waitlistStatusTone,
} from "@/features/tables/reservation";
import {
  RESERVATION_STATUSES,
  type ReservationType,
  type WaitlistEntryType,
  type WaitlistStatus,
} from "@/features/tables/types";
import { ReservationForm } from "@/features/tables/forms/ReservationForm";
import { WaitlistForm } from "@/features/tables/forms/WaitlistForm";
import { canUseCapability } from "@/features/employee/capabilities";

/** The backend caps a page at 100; the date filter is applied on this page. */
const PAGE_SIZE = 100;

const controlClass =
  "w-full py-2 px-3 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none text-sm text-stone-800 dark:text-stone-100";
const labelClass = "text-sm font-medium text-stone-700 dark:text-stone-300";

/**
 * Reservations + waitlist (#279, backend #278): server-paged reservation list
 * with a client-side date filter, create/edit/delete, and the walk-in queue
 * beside it. `GET /reservation` has no date parameter, so the date range
 * narrows the loaded page; the hint says so when more pages exist.
 */
export default function ReservationsPage() {
  const dispatch = useAppDispatch();
  const {
    reservations,
    reservationsTotal,
    waitlist,
    tables,
    pending,
    error,
    lastError,
  } = useAppSelector((state) => state.tables);
  const user = useAppSelector((state) => state.user.user);
  const canWrite = canUseCapability(user, "tables:write");

  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [reservationModal, setReservationModal] = useState<{
    reservation: ReservationType | null;
  } | null>(null);
  const [waitlistModal, setWaitlistModal] = useState(false);
  const [deleteReservationTarget, setDeleteReservationTarget] =
    useState<ReservationType | null>(null);
  const [deleteWaitlistTarget, setDeleteWaitlistTarget] =
    useState<WaitlistEntryType | null>(null);

  const load = useCallback(() => {
    dispatch(
      getReservations({
        page,
        limit: PAGE_SIZE,
        status: status || undefined,
      })
    );
    dispatch(getWaitlist({ page: 1, limit: PAGE_SIZE }));
    dispatch(getTables({ page: 1, limit: PAGE_SIZE }));
  }, [dispatch, page, status]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    setPage(1);
  }, [status]);

  const tableLabel = (id: string | null) =>
    tables.find((table) => table._id === id)?.label ?? "بدون میز";

  const rangeInvalid =
    Boolean(from && to) &&
    new Date(from).getTime() > new Date(to).getTime();
  const filtered = rangeInvalid
    ? reservations
    : filterByDayRange(reservations, from, to, (row) => row.startsAt);

  const totalPages = Math.max(1, Math.ceil(reservationsTotal / PAGE_SIZE));
  const listState = classifyLoad({
    pending,
    error,
    count: reservations.length,
  });
  const waitlistState = classifyLoad({
    pending,
    error,
    count: waitlist.length,
  });
  const dateFiltered = Boolean(from || to);

  const closeModals = () => {
    setReservationModal(null);
    setWaitlistModal(false);
    load();
  };

  const confirmDeleteReservation = () => {
    if (!deleteReservationTarget) return;
    dispatch(deleteReservation(deleteReservationTarget._id))
      .unwrap()
      .then((res) => {
        notifySuccess(res.message, "رزرو حذف شد");
        load();
      })
      .catch((err) => notifyError(err))
      .finally(() => setDeleteReservationTarget(null));
  };

  const confirmDeleteWaitlist = () => {
    if (!deleteWaitlistTarget) return;
    dispatch(deleteWaitlistEntry(deleteWaitlistTarget._id))
      .unwrap()
      .then((res) => {
        notifySuccess(res.message, "مورد لیست انتظار حذف شد");
        load();
      })
      .catch((err) => notifyError(err))
      .finally(() => setDeleteWaitlistTarget(null));
  };

  const moveWaitlist = (entry: WaitlistEntryType, next: WaitlistStatus) => {
    dispatch(updateWaitlistEntry({ id: entry._id, status: next }))
      .unwrap()
      .then((res) => {
        notifySuccess(res.message, "وضعیت لیست انتظار به‌روزرسانی شد");
        load();
      })
      .catch((err) => notifyError(err));
  };

  const reservationActions = (row: ReservationType) =>
    canWrite ? (
      <div className="flex justify-center gap-1">
        <button
          type="button"
          onClick={() => setReservationModal({ reservation: row })}
          className="p-2 rounded-lg text-ember-600 dark:text-ember-200 hover:bg-ember-500/10 transition motion-reduce:transition-none cursor-pointer"
          aria-label={`ویرایش رزرو ${row.customerName}`}
          title="ویرایش"
        >
          <Edit size={18} />
        </button>
        <button
          type="button"
          onClick={() => setDeleteReservationTarget(row)}
          className="p-2 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-500/10 transition motion-reduce:transition-none cursor-pointer"
          aria-label={`حذف رزرو ${row.customerName}`}
          title="حذف"
        >
          <Trash2 size={18} />
        </button>
      </div>
    ) : (
      <span className="block text-center text-stone-400 dark:text-stone-500">
        —
      </span>
    );

  return (
    <>
      <ConfirmDialog
        isOpen={deleteReservationTarget !== null}
        title="حذف رزرو"
        description={
          deleteReservationTarget
            ? `رزرو «${deleteReservationTarget.customerName}» برای همیشه حذف می‌شود. ادامه می‌دهید؟`
            : undefined
        }
        confirmText="بله، حذف کن"
        cancelText="لغو"
        pending={pending}
        onConfirm={confirmDeleteReservation}
        onCancel={() => setDeleteReservationTarget(null)}
      />

      <ConfirmDialog
        isOpen={deleteWaitlistTarget !== null}
        title="حذف از لیست انتظار"
        description={
          deleteWaitlistTarget
            ? `«${deleteWaitlistTarget.customerName}» از لیست انتظار حذف می‌شود. ادامه می‌دهید؟`
            : undefined
        }
        confirmText="بله، حذف کن"
        cancelText="لغو"
        pending={pending}
        onConfirm={confirmDeleteWaitlist}
        onCancel={() => setDeleteWaitlistTarget(null)}
      />

      <Modal
        isOpen={canWrite && reservationModal !== null}
        onClose={() => setReservationModal(null)}
        title={reservationModal?.reservation ? "ویرایش رزرو" : "رزرو جدید"}
        maxWidth="max-w-lg"
        mobileSheet
      >
        <ReservationForm
          reservation={reservationModal?.reservation}
          tables={tables}
          reservations={reservations}
          onClose={closeModals}
        />
      </Modal>

      <Modal
        isOpen={canWrite && waitlistModal}
        onClose={() => setWaitlistModal(false)}
        title="افزودن به لیست انتظار"
        maxWidth="max-w-md"
        mobileSheet
      >
        <WaitlistForm onClose={closeModals} />
      </Modal>

      <div className="space-y-6">
        <Card>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-4">
            <h1 className="text-lg font-bold text-stone-900 dark:text-stone-100 flex items-center gap-2">
              <CalendarDays
                size={20}
                className="text-ember-600 dark:text-ember-200"
              />
              رزرو میز
            </h1>
            {canWrite && (
              <Button
                type="button"
                size="sm"
                className="gap-2"
                onClick={() => setReservationModal({ reservation: null })}
              >
                <Plus size={18} />
                رزرو جدید
              </Button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 mb-4">
            <JalaliDateInput label="از تاریخ" value={from} onChange={setFrom} />
            <JalaliDateInput label="تا تاریخ" value={to} onChange={setTo} />
            <div className="flex flex-col gap-1">
              <label htmlFor="reservation-status" className={labelClass}>
                وضعیت
              </label>
              <select
                id="reservation-status"
                value={status}
                onChange={(event) => setStatus(event.target.value)}
                className={controlClass}
              >
                <option value="">همه وضعیت‌ها</option>
                {RESERVATION_STATUSES.map((value) => (
                  <option key={value} value={value}>
                    {reservationStatusLabel(value)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {rangeInvalid && (
            <p className="mb-4 text-sm text-red-600 dark:text-red-400">
              تاریخ شروع نمی‌تواند بعد از تاریخ پایان باشد؛ فیلتر تاریخ اعمال
              نشد.
            </p>
          )}

          {dateFiltered && !rangeInvalid && reservationsTotal > reservations.length && (
            <p className="mb-4 text-xs text-stone-500 dark:text-stone-400">
              فیلتر تاریخ روی رزروهای همین صفحه اعمال می‌شود؛ برای دیدن بقیه،
              صفحه را عوض کنید.
            </p>
          )}

          {listState === "stale" && (
            <div className="mb-4">
              <StaleNotice onRetry={load} />
            </div>
          )}

          {/* Desktop table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm text-right">
              <thead className="text-xs uppercase text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-white/10">
                <tr>
                  <th className="px-4 py-3">مشتری</th>
                  <th className="px-4 py-3">میز</th>
                  <th className="px-4 py-3">زمان</th>
                  <th className="px-4 py-3 text-center">مهمان</th>
                  <th className="px-4 py-3 text-center">وضعیت</th>
                  <th className="px-4 py-3 text-center">اکشن</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((row) => (
                  <tr
                    key={row._id}
                    className="border-b border-stone-100 dark:border-white/5 hover:bg-stone-50 dark:hover:bg-white/5 transition-colors motion-reduce:transition-none"
                  >
                    <td className="px-4 py-3">
                      <span className="block font-medium text-stone-900 dark:text-stone-100">
                        {row.customerName}
                      </span>
                      {row.customerPhone && (
                        <span
                          dir="ltr"
                          className="block text-xs text-stone-500 dark:text-stone-400"
                        >
                          {row.customerPhone}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-stone-600 dark:text-stone-300">
                      {tableLabel(row.tableId)}
                    </td>
                    <td className="px-4 py-3 text-xs text-stone-600 dark:text-stone-300">
                      <span className="block whitespace-nowrap">
                        {formatFaDateTime(row.startsAt)}
                      </span>
                      <span className="block whitespace-nowrap text-stone-500 dark:text-stone-400">
                        تا {formatFaDateTime(row.endsAt)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-center text-stone-600 dark:text-stone-300">
                      {formatNumber(row.partySize)}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <Badge tone={reservationStatusTone(row.status)}>
                        {reservationStatusLabel(row.status)}
                      </Badge>
                    </td>
                    <td className="px-4 py-3">{reservationActions(row)}</td>
                  </tr>
                ))}

                {filtered.length === 0 && (
                  <tr>
                    <td
                      colSpan={6}
                      className="text-center py-6 text-stone-500 dark:text-stone-400"
                    >
                      {listState === "loading" ? (
                        "در حال دریافت..."
                      ) : listState === "error" ? (
                        <ErrorState
                          compact
                          error={lastError}
                          message={loadErrorMessage(
                            error,
                            "دریافت رزروها انجام نشد"
                          )}
                          onRetry={load}
                        />
                      ) : dateFiltered && reservations.length > 0 ? (
                        "رزروی در این بازه تاریخ پیدا نشد"
                      ) : (
                        "رزروی پیدا نشد"
                      )}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Phone cards: one reservation per row, holds at 300px */}
          <div className="md:hidden space-y-2">
            {filtered.map((row) => (
              <div
                key={row._id}
                className="min-w-0 rounded-xl border border-stone-200 dark:border-white/10 p-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-stone-900 dark:text-stone-100">
                      {row.customerName}
                    </p>
                    <p className="text-xs text-stone-500 dark:text-stone-400">
                      {tableLabel(row.tableId)}
                    </p>
                  </div>
                  <Badge tone={reservationStatusTone(row.status)}>
                    {reservationStatusLabel(row.status)}
                  </Badge>
                </div>
                <p className="mt-2 text-xs text-stone-600 dark:text-stone-300">
                  {formatFaDateTime(row.startsAt)} تا{" "}
                  {formatFaDateTime(row.endsAt)}
                </p>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1 text-xs text-stone-500 dark:text-stone-400">
                    <Users size={14} aria-hidden="true" />
                    {formatNumber(row.partySize)} مهمان
                  </span>
                  {reservationActions(row)}
                </div>
              </div>
            ))}

            {filtered.length === 0 &&
              (listState === "error" ? (
                <div className="rounded-xl border border-stone-200 dark:border-white/10 p-3">
                  <ErrorState
                    compact
                    error={lastError}
                    message={loadErrorMessage(error, "دریافت رزروها انجام نشد")}
                    onRetry={load}
                  />
                </div>
              ) : (
                <p className="rounded-xl border border-stone-200 dark:border-white/10 p-6 text-center text-sm text-stone-500 dark:text-stone-400">
                  {listState === "loading"
                    ? "در حال دریافت..."
                    : dateFiltered && reservations.length > 0
                      ? "رزروی در این بازه تاریخ پیدا نشد"
                      : "رزروی پیدا نشد"}
                </p>
              ))}
          </div>

          <Pagination
            currentPage={page}
            totalPages={totalPages}
            onPageChange={setPage}
          />
        </Card>

        <Card>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-4">
            <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100 flex items-center gap-2">
              <UserPlus size={20} className="text-ember-600 dark:text-ember-200" />
              لیست انتظار
            </h2>
            {canWrite && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="gap-2"
                onClick={() => setWaitlistModal(true)}
              >
                <Plus size={18} />
                افزودن مهمان
              </Button>
            )}
          </div>

          {waitlistState === "stale" && (
            <div className="mb-4">
              <StaleNotice onRetry={load} />
            </div>
          )}

          <ul className="space-y-2">
            {waitlist.map((entry) => (
              <li
                key={entry._id}
                className="min-w-0 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200 dark:border-white/10 p-3"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium text-stone-900 dark:text-stone-100">
                    {entry.customerName}
                  </p>
                  <p className="text-xs text-stone-500 dark:text-stone-400">
                    {formatNumber(entry.partySize)} مهمان
                    {entry.customerPhone ? ` • ${entry.customerPhone}` : ""}
                    {entry.notes ? ` • ${entry.notes}` : ""}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  <Badge tone={waitlistStatusTone(entry.status)}>
                    {waitlistStatusLabel(entry.status)}
                  </Badge>
                  {canWrite &&
                    nextWaitlistStatuses(entry.status).map((next) => (
                      <button
                        key={next}
                        type="button"
                        onClick={() => moveWaitlist(entry, next)}
                        className={`px-2 py-1 rounded-lg text-xs transition motion-reduce:transition-none cursor-pointer ${
                          next === "seated"
                            ? "bg-green-500/10 text-green-700 dark:bg-green-500/15 dark:text-green-300 hover:bg-green-500/20 dark:hover:bg-green-500/25"
                            : "bg-red-500/10 text-red-700 dark:bg-red-500/15 dark:text-red-300 hover:bg-red-500/20 dark:hover:bg-red-500/25"
                        }`}
                      >
                        {next === "seated" ? "نشاندن" : "لغو"}
                      </button>
                    ))}
                  {canWrite && (
                    <button
                      type="button"
                      onClick={() => setDeleteWaitlistTarget(entry)}
                      className="p-1.5 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-500/10 transition motion-reduce:transition-none cursor-pointer"
                      aria-label={`حذف ${entry.customerName} از لیست انتظار`}
                      title="حذف"
                    >
                      <Trash2 size={16} />
                    </button>
                  )}
                </div>
              </li>
            ))}

            {waitlist.length === 0 && (
              <li className="rounded-xl border border-stone-200 dark:border-white/10 p-6 text-center text-sm text-stone-500 dark:text-stone-400">
                {waitlistState === "loading"
                  ? "در حال دریافت..."
                  : waitlistState === "error"
                    ? "دریافت لیست انتظار انجام نشد"
                    : "کسی در لیست انتظار نیست"}
              </li>
            )}
          </ul>
        </Card>
      </div>
    </>
  );
}
