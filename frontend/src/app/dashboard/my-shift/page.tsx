"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useDispatch, useSelector } from "react-redux";
import { AppDispatch, RootState } from "@/store";
import { getCashRegisters } from "@/store/cashRegister/action";
import {
  getOpenShift,
  getShifts,
  clockIn,
  clockOut,
} from "@/store/shift/action";
import {
  buildClockInBody,
  hasAssignableRegisters,
  selectOwnShifts,
} from "@/store/shift/bodies";
import { isEmployeeRole } from "@/store/user/role";
import { canUseCapability } from "@/features/employee/capabilities";
import { isCounterAllowed, upgradeTargetForCounter } from "@/store/subscription/format";
import { notifySuccess, notifyError } from "@/libs/toast";
import {
  cashDifference,
  formatShiftDuration,
  shiftElapsedMs,
} from "@/features/shift/summary";
import { formatFaDateTime } from "@/features/order/constants";
import { ShiftVariance } from "@/features/shift/Variance";
import {
  formatPrice,
  mapLatinDigits,
  normalizeDigits,
  parseNumericInput,
} from "@/libs/price";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import Pagination from "@/components/dashboard/Pagination";
import PlanUpgradePrompt from "@/components/subscription/PlanUpgradePrompt";
import type { DsTone } from "@/libs/ds";

const INPUT_CLASS =
  "w-full py-2 px-3 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none text-sm text-stone-800 dark:text-stone-100 transition motion-reduce:transition-none";

const LABEL_CLASS =
  "block text-sm font-medium text-stone-700 dark:text-stone-300";

/** Shift lifecycle on the wire is `open` / `closed` — nothing else. */
const SHIFT_STATUS_TONE: Record<string, DsTone> = {
  open: "success",
  closed: "neutral",
};

const SHIFT_STATUS_LABEL: Record<string, string> = {
  open: "باز",
  closed: "بسته",
};

const HISTORY_PAGE_SIZE = 10;

/**
 * A money field as a Toman integer. Text input (not `type=number`) is used
 * because a Persian keyboard sends Persian digits; `mapLatinDigits` +
 * `parseNumericInput` are the one documented read path for that. Empty or
 * unreadable input is `null`, never a silent 0.
 */
function parseMoneyInput(raw: string): number | null {
  if (raw.trim() === "" || normalizeDigits(raw) === "") return null;
  const value = Math.round(parseNumericInput(raw));
  return Number.isFinite(value) && value >= 0 ? value : null;
}

type ShiftRow = {
  _id: string;
  employeeId?: string | null;
  cashRegisterId?: string;
  clockInAt?: string | null;
  clockOutAt?: string | null;
  durationMinutes?: number;
  status?: string;
  notes?: string;
  openingCash?: number;
  cashSalesTotal?: number;
  expectedCash?: number;
  closingCash?: number | null;
  discrepancy?: number;
};

/**
 * «شیفت من» for both roles (cash contract).
 * - The clock-in body is EXACTLY `{ cashRegisterId, openingCash? }` —
 *   `employeeId` is never sent (employee identity comes from the session,
 *   owner self-open is the absent field).
 * - History is the forced-self list: employees see what the server scoped to
 *   them, owners see only their self-opens (`employeeId` null).
 * - Closing cash is required by this UI: a drawer closed without a physical
 *   count has no meaningful variance.
 */
export default function MyShiftPage() {
  const dispatch = useDispatch<AppDispatch>();
  const openShift = useSelector((s: RootState) => s.shift.openShift) as unknown as ShiftRow | null;
  const lastClosed = useSelector(
    (s: RootState) => s.shift.lastClosed,
  ) as unknown as ShiftRow | null;
  const shiftItems = useSelector(
    (s: RootState) => s.shift.items,
  ) as unknown as ShiftRow[];
  const registers = useSelector((s: RootState) => s.cashRegister.items) as {
    _id: string;
    name?: string;
  }[];
  const pending = useSelector((s: RootState) => s.shift.pending);
  const openShiftPending = useSelector(
    (s: RootState) => s.shift.openShiftPending,
  );
  const openShiftError = useSelector((s: RootState) => s.shift.openShiftError);
  const user = useSelector((s: RootState) => s.user.user);
  const userRole = user?.role;
  const isEmployee = isEmployeeRole(userRole);
  const canWriteShifts = canUseCapability(user, "shifts:write");
  const current = useSelector((s: RootState) => s.subscription.current);
  const plans = useSelector((s: RootState) => s.subscription.plans);
  const limits = current?.plan?.limits;
  // Employees have no tenant plan snapshot (see `hooks/Auth.tsx`); the
  // register gate is the owner's plan, so it never applies to staff.
  const registersLocked =
    !isEmployee && !isCounterAllowed(limits, "cashRegisters");

  const [selectedRegister, setSelectedRegister] = useState("");
  const [openingCash, setOpeningCash] = useState("");
  const [closingCash, setClosingCash] = useState("");
  const [closeNotes, setCloseNotes] = useState("");
  const [historyPage, setHistoryPage] = useState(1);
  const [now, setNow] = useState(Date.now());
  // Tracks the first resolution of GET /shift/open so the page never
  // flashes the clock-in form before the initial fetch settles.
  const [openShiftReady, setOpenShiftReady] = useState(false);
  const showOpenShiftLoading =
    !openShiftReady ||
    (openShiftPending && !openShift && !openShiftError);
  const showOpenShiftError = !!openShiftError && !openShift;
  // Local in-flight guard: s.shift.pending only tracks getShifts, not the
  // clock thunks — without this a double-click double-submits silently.
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    dispatch(getOpenShift()).finally(() => setOpenShiftReady(true));
    dispatch(getCashRegisters());
    dispatch(getShifts());
  }, [dispatch]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  // While a shift is open, refresh the live cash figure so the cashier sees
  // the drawer total move with new cash orders (30s, same cadence as the
  // order feed). The local second-timer only moves the elapsed clock.
  useEffect(() => {
    if (!openShift?._id || busy) return;
    const t = setInterval(() => dispatch(getOpenShift()), 30_000);
    return () => clearInterval(t);
  }, [dispatch, openShift?._id, busy]);

  // An employee with no linked register gets `{ items: [] }` — keep the
  // picker honest instead of rendering an empty `<select>`.
  const canPick = hasAssignableRegisters(registers);

  const ownHistory = useMemo(() => {
    const rows = selectOwnShifts(shiftItems ?? [], userRole);
    // The active shift already owns the top card; do not show it twice.
    return openShift?._id
      ? rows.filter((shift) => shift._id !== openShift._id)
      : rows;
  }, [shiftItems, userRole, openShift]);

  const totalPages = Math.max(
    1,
    Math.ceil(ownHistory.length / HISTORY_PAGE_SIZE),
  );
  const safePage = Math.min(Math.max(1, historyPage), totalPages);
  const pageRows = useMemo(
    () =>
      ownHistory.slice(
        (safePage - 1) * HISTORY_PAGE_SIZE,
        safePage * HISTORY_PAGE_SIZE,
      ),
    [ownHistory, safePage],
  );

  const registerNameOf = (id: string | undefined) => {
    if (!id) return "—";
    return registers.find((r) => r._id === id)?.name ?? "—";
  };

  const handleClockIn = async () => {
    if (busy) return;
    const openingValue =
      openingCash.trim() === "" ? "" : parseMoneyInput(openingCash);
    if (openingValue === null) {
      notifyError("مبلغ اولیه معتبر نیست.");
      return;
    }
    const built = buildClockInBody({
      cashRegisterId: selectedRegister,
      openingCash: openingValue,
    });
    if (!built.body) {
      notifyError(built.error ?? "صندوق را انتخاب کن.");
      return;
    }
    setBusy(true);
    try {
      await dispatch(clockIn(built.body)).unwrap();
      notifySuccess("شیفت باز شد");
      setOpeningCash("");
      dispatch(getOpenShift());
      dispatch(getShifts());
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
    }
  };

  const closingNum = parseMoneyInput(closingCash);
  const openingNum = Number(openShift?.openingCash ?? 0);
  const salesNum = Number(openShift?.cashSalesTotal ?? 0);
  const previewExpected = openingNum + salesNum;
  const previewDiff =
    closingNum === null || !Number.isFinite(closingNum) || closingNum < 0
      ? null
      : cashDifference(closingNum, previewExpected);
  const closingValid = previewDiff !== null;
  const elapsed = openShift?.clockInAt
    ? Math.round(shiftElapsedMs(openShift.clockInAt, now) / 60000)
    : 0;

  const handleClockOut = async () => {
    if (!openShift?._id || busy) return;
    if (!closingValid || closingNum === null) {
      notifyError("برای بستن شیفت، مبلغ نقدی شمارش‌شده را وارد کنید.");
      return;
    }
    setBusy(true);
    try {
      const trimmedNotes = closeNotes.trim();
      await dispatch(
        clockOut({
          shiftId: openShift._id,
          closingCash: closingNum,
          ...(trimmedNotes ? { notes: trimmedNotes } : {}),
        }),
      ).unwrap();
      notifySuccess("شیفت بسته شد");
      setClosingCash("");
      setCloseNotes("");
      dispatch(getOpenShift());
      dispatch(getShifts());
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl md:text-3xl font-bold text-stone-900 dark:text-stone-100">
          شیفت من
        </h1>
        <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
          صندوق را باز کنید، فروش نقدی را ببینید و در پایان با شمارش دقیق ببندید.
        </p>
      </div>

      {showOpenShiftLoading ? (
        <Card>
          <p className="text-sm text-stone-500 dark:text-stone-400">
            در حال دریافت شیفت...
          </p>
        </Card>
      ) : showOpenShiftError ? (
        <Card>
          <p className="text-sm text-red-600 dark:text-red-400 mb-3">
            دریافت شیفت با خطا مواجه شد.
          </p>
          <Button type="button" onClick={() => dispatch(getOpenShift())}>
            تلاش مجدد
          </Button>
        </Card>
      ) : openShift ? (
        <Card>
          <div className="flex items-center gap-2 flex-wrap mb-4">
            <Badge tone="warning">شیفت فعال</Badge>
            <p className="text-sm text-stone-600 dark:text-stone-300">
              <span className="font-bold text-stone-900 dark:text-stone-100">
                {formatShiftDuration(elapsed)}
              </span>{" "}
              از شروع شیفت
            </p>
          </div>

          <p className="text-sm text-stone-600 dark:text-stone-300 mb-4">
            صندوق:{" "}
            <span className="font-medium text-stone-900 dark:text-stone-100">
              {registerNameOf(openShift.cashRegisterId)}
            </span>
            <span className="mx-2 text-stone-300 dark:text-stone-600">|</span>
            شروع: {formatFaDateTime(openShift.clockInAt ?? undefined)}
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm mb-4">
            <div className="rounded-xl bg-stone-100 dark:bg-white/5 p-3">
              <span className="text-stone-500 dark:text-stone-400">موجودی اول</span>
              <p className="font-bold text-stone-900 dark:text-stone-100 mt-1">
                {formatPrice(openingNum)}
              </p>
            </div>
            <div className="rounded-xl bg-stone-100 dark:bg-white/5 p-3">
              <span className="text-stone-500 dark:text-stone-400">
                فروش نقدی تا این لحظه
              </span>
              <p className="font-bold text-stone-900 dark:text-stone-100 mt-1">
                {formatPrice(salesNum)}
              </p>
            </div>
            <div className="rounded-xl bg-stone-100 dark:bg-white/5 p-3">
              <span className="text-stone-500 dark:text-stone-400">
                مورد انتظار در صندوق
              </span>
              <p className="font-bold text-ember-700 dark:text-ember-200 mt-1">
                {formatPrice(previewExpected)}
              </p>
            </div>
          </div>

          <p className="text-xs text-stone-500 dark:text-stone-400 mb-4">
            فقط پرداخت‌های نقدی در صندوق شمرده می‌شوند؛ کارت و نسیه جدا هستند.
          </p>

          {canWriteShifts ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="my-shift-closing" className={LABEL_CLASS}>
                    مبلغ نقدی شمارش‌شده
                  </label>
                  <input
                    id="my-shift-closing"
                    type="text"
                    inputMode="numeric"
                    dir="ltr"
                    placeholder="مثلاً 1250000"
                    value={mapLatinDigits(closingCash)}
                    onChange={(e) =>
                      setClosingCash(mapLatinDigits(e.target.value))
                    }
                    className={`${INPUT_CLASS} mt-1`}
                  />
                </div>
                <div>
                  <label htmlFor="my-shift-notes" className={LABEL_CLASS}>
                    یادداشت پایان شیفت
                  </label>
                  <input
                    id="my-shift-notes"
                    type="text"
                    placeholder="مثلاً اختلاف به‌خاطر خرید لوازم"
                    maxLength={500}
                    value={closeNotes}
                    onChange={(e) => setCloseNotes(e.target.value)}
                    className={`${INPUT_CLASS} mt-1`}
                  />
                </div>
              </div>

              <div className="mt-4 flex items-center justify-between gap-3 flex-wrap">
                <p
                  className={`text-sm font-semibold ${
                    previewDiff === null
                      ? "text-stone-500 dark:text-stone-400"
                      : previewDiff === 0
                        ? "text-green-600 dark:text-green-400"
                        : "text-red-600 dark:text-red-400"
                  }`}
                >
                  اختلاف پیش‌نمایش:{" "}
                  {previewDiff === null ? "—" : formatPrice(previewDiff)}
                </p>
                <Button
                  type="button"
                  variant="destructive"
                  onClick={handleClockOut}
                  disabled={pending || busy || !closingValid}
                >
                  {busy ? "لطفا صبر کنید..." : "بستن صندوق"}
                </Button>
              </div>
              {!closingValid && (
                <p className="mt-2 text-xs text-stone-500 dark:text-stone-400">
                  برای بستن شیفت، مبلغ نقدی شمارش‌شده را وارد کنید.
                </p>
              )}
            </>
          ) : (
            <p className="text-xs text-stone-500 dark:text-stone-400">
              فقط مشاهده — دسترسی ثبت پایان شیفت برای این حساب فعال نیست.
            </p>
          )}
        </Card>
      ) : !canWriteShifts ? (
        <Card>
          <p className="text-sm text-stone-600 dark:text-stone-300">
            فقط مشاهده — دسترسی شروع شیفت برای این حساب فعال نیست.
          </p>
        </Card>
      ) : registersLocked ? (
        <PlanUpgradePrompt
          title="صندوق‌ها در پلن فعلی شما فعال نیست"
          description="برای باز کردن شیفت، پلن اشتراک خود را ارتقا دهید."
          requiredPlan={upgradeTargetForCounter(plans, "cashRegisters")}
        />
      ) : (
        <Card>
          {!canPick ? (
            isEmployee ? (
              <p className="text-sm text-stone-600 dark:text-stone-300">
                صندوقی به شما تخصیص داده نشده است. از مدیر بخواهید یک صندوق را
                به شما وصل کند.
              </p>
            ) : (
              <div className="space-y-3">
                <p className="text-sm text-stone-600 dark:text-stone-300">
                  صندوقی ثبت نشده است. اول یک صندوق بسازید.
                </p>
                <Link
                  href="/dashboard/cash-registers"
                  className="inline-flex items-center justify-center rounded-xl font-medium transition-all active:scale-[0.97] motion-reduce:active:scale-100 focus:outline-none focus:ring-2 focus:ring-ember-500/50 disabled:opacity-50 cursor-pointer bg-ember-500 hover:bg-ember-600 text-white shadow-sm px-4 py-2 text-sm"
                >
                  رفتن به صندوق‌ها
                </Link>
              </div>
            )
          ) : (
            <div className="space-y-3">
              <div>
                <label htmlFor="my-shift-register" className={LABEL_CLASS}>
                  صندوق
                </label>
                <select
                  id="my-shift-register"
                  className={`${INPUT_CLASS} mt-1 cursor-pointer`}
                  value={selectedRegister}
                  onChange={(e) => setSelectedRegister(e.target.value)}
                >
                  <option value="">انتخاب صندوق</option>
                  {registers.map((r) => (
                    <option key={r._id} value={r._id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="my-shift-opening" className={LABEL_CLASS}>
                  موجودی اول صندوق
                </label>
                <input
                  id="my-shift-opening"
                  type="text"
                  inputMode="numeric"
                  dir="ltr"
                  placeholder="مثلاً 500000"
                  value={mapLatinDigits(openingCash)}
                  onChange={(e) => setOpeningCash(mapLatinDigits(e.target.value))}
                  className={`${INPUT_CLASS} mt-1`}
                />
              </div>
              <Button
                type="button"
                onClick={handleClockIn}
                disabled={pending || busy || !selectedRegister}
              >
                {busy ? "لطفا صبر کنید..." : "باز کردن صندوق"}
              </Button>
            </div>
          )}
        </Card>
      )}

      {lastClosed && (
        <Card>
          <h2 className="text-lg font-semibold text-stone-900 dark:text-stone-100 mb-1">
            آخرین بستن صندوق
          </h2>
          <p className="text-xs text-stone-500 dark:text-stone-400 mb-4">
            {formatFaDateTime(lastClosed.clockOutAt ?? undefined)}
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
            <SummaryMetric label="اولیه" value={formatPrice(lastClosed.openingCash ?? 0)} />
            <SummaryMetric label="فروش نقدی" value={formatPrice(lastClosed.cashSalesTotal ?? 0)} />
            <SummaryMetric label="مورد انتظار" value={formatPrice(lastClosed.expectedCash ?? 0)} />
            <SummaryMetric label="شمارش‌شده" value={formatPrice(lastClosed.closingCash ?? 0)} />
          </div>
          <p
            className={`mt-3 text-sm font-semibold ${
              Number(lastClosed.discrepancy ?? 0) === 0
                ? "text-green-600 dark:text-green-400"
                : "text-red-600 dark:text-red-400"
            }`}
          >
            اختلاف: {formatPrice(lastClosed.discrepancy ?? 0)}
          </p>
          {lastClosed.notes && (
            <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">
              {lastClosed.notes}
            </p>
          )}
        </Card>
      )}

      <Card>
        <h2 className="text-lg font-semibold text-stone-900 dark:text-stone-100 mb-4">
          سوابق شیفت‌های من
        </h2>
        {ownHistory.length === 0 ? (
          <p className="text-stone-500 dark:text-stone-400 text-center py-6 text-sm">
            شیفتی ثبت نشده است.
          </p>
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm text-right">
                <thead className="text-xs uppercase text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-white/10">
                  <tr>
                    <th className="px-4 py-3">صندوق</th>
                    <th className="px-4 py-3">شروع</th>
                    <th className="px-4 py-3">پایان</th>
                    <th className="px-4 py-3">مدت</th>
                    <th className="px-4 py-3">وضعیت</th>
                    <th className="px-4 py-3">اولیه</th>
                    <th className="px-4 py-3">فروش نقدی</th>
                    <th className="px-4 py-3">مورد انتظار</th>
                    <th className="px-4 py-3">شمارش‌شده</th>
                    <th className="px-4 py-3">اختلاف</th>
                  </tr>
                </thead>
                <tbody>
                  {pageRows.map((s) => (
                    <tr
                      key={s._id}
                      className="border-b border-stone-100 dark:border-white/5 hover:bg-stone-50 dark:hover:bg-white/5 transition-colors motion-reduce:transition-none"
                    >
                      <td className="px-4 py-3 text-stone-600 dark:text-stone-300">
                        {registerNameOf(s.cashRegisterId)}
                      </td>
                      <td className="px-4 py-3 text-stone-600 dark:text-stone-300 whitespace-nowrap">
                        {formatFaDateTime(s.clockInAt ?? undefined)}
                      </td>
                      <td className="px-4 py-3 text-stone-600 dark:text-stone-300 whitespace-nowrap">
                        {formatFaDateTime(s.clockOutAt ?? undefined)}
                      </td>
                      <td className="px-4 py-3 text-stone-600 dark:text-stone-300">
                        {formatShiftDuration(s.durationMinutes)}
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={SHIFT_STATUS_TONE[s.status ?? ""] ?? "neutral"}>
                          {SHIFT_STATUS_LABEL[s.status ?? ""] ?? s.status}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-stone-600 dark:text-stone-300">
                        {formatPrice(s.openingCash ?? 0)}
                      </td>
                      <td className="px-4 py-3 text-stone-600 dark:text-stone-300">
                        {s.status === "open" ? "در جریان" : formatPrice(s.cashSalesTotal ?? 0)}
                      </td>
                      <td className="px-4 py-3 text-stone-600 dark:text-stone-300">
                        {s.status === "open" ? "—" : formatPrice(s.expectedCash ?? 0)}
                      </td>
                      <td className="px-4 py-3 text-stone-600 dark:text-stone-300">
                        {s.closingCash === null || s.closingCash === undefined
                          ? "—"
                          : formatPrice(s.closingCash)}
                      </td>
                      <td className="px-4 py-3">
                        <ShiftVariance status={s.status} discrepancy={s.discrepancy} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="md:hidden space-y-2">
              {pageRows.map((s) => (
                <div
                  key={s._id}
                  className="rounded-xl border border-stone-200 dark:border-white/10 p-3 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-stone-900 dark:text-stone-100">
                        {registerNameOf(s.cashRegisterId)}
                      </p>
                      <p className="text-xs text-stone-500 dark:text-stone-400">
                        {formatFaDateTime(s.clockInAt ?? undefined)} تا{" "}
                        {formatFaDateTime(s.clockOutAt ?? undefined)}
                      </p>
                    </div>
                    <Badge tone={SHIFT_STATUS_TONE[s.status ?? ""] ?? "neutral"}>
                      {SHIFT_STATUS_LABEL[s.status ?? ""] ?? s.status}
                    </Badge>
                  </div>
                  <p className="text-xs text-stone-500 dark:text-stone-400">
                    مدت: {formatShiftDuration(s.durationMinutes)}
                  </p>
                  <div className="grid grid-cols-2 gap-2 text-sm">
                    <SummaryMetric label="اولیه" value={formatPrice(s.openingCash ?? 0)} />
                    <SummaryMetric
                      label="فروش نقدی"
                      value={
                        s.status === "open"
                          ? "در جریان"
                          : formatPrice(s.cashSalesTotal ?? 0)
                      }
                    />
                    <SummaryMetric
                      label="مورد انتظار"
                      value={s.status === "open" ? "—" : formatPrice(s.expectedCash ?? 0)}
                    />
                    <SummaryMetric
                      label="شمارش‌شده"
                      value={
                        s.closingCash === null || s.closingCash === undefined
                          ? "—"
                          : formatPrice(s.closingCash)
                      }
                    />
                  </div>
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-stone-500 dark:text-stone-400">اختلاف</span>
                    <ShiftVariance status={s.status} discrepancy={s.discrepancy} />
                  </div>
                  {s.notes && (
                    <p className="text-xs text-stone-500 dark:text-stone-400">
                      {s.notes}
                    </p>
                  )}
                </div>
              ))}
            </div>

            <Pagination
              currentPage={safePage}
              totalPages={totalPages}
              onPageChange={setHistoryPage}
            />
          </>
        )}
      </Card>
    </div>
  );
}

function SummaryMetric({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <span className="block text-xs text-stone-500 dark:text-stone-400">
        {label}
      </span>
      <p className="mt-1 font-bold text-stone-900 dark:text-stone-100">
        {value}
      </p>
    </div>
  );
}
