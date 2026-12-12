"use client";

import { useEffect, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { AppDispatch, RootState } from "@/store";
import { getShifts, getPerformance } from "@/store/shift/action";
import { getEmployees } from "@/store/employee/action";
import { getCashRegisters } from "@/store/cashRegister/action";
import { formatFaDateTime } from "@/features/order/constants";
import { formatShiftDuration } from "@/features/shift/summary";
import { ShiftVariance } from "@/features/shift/Variance";
import { formatNumber, formatPrice } from "@/libs/price";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { ErrorState, StaleNotice } from "@/components/ErrorState";
import {
  classifyLoad,
  loadErrorMessage,
} from "@/features/dashboard/load-state";
import type { DsTone } from "@/libs/ds";

/** Shift lifecycle on the wire is `open` / `closed` — nothing else. */
const SHIFT_STATUS_TONE: Record<string, DsTone> = {
  open: "success",
  closed: "neutral",
};

const SHIFT_STATUS_LABEL: Record<string, string> = {
  open: "باز",
  closed: "بسته",
};

type EmployeeOption = { _id: string; name?: string; username?: string };
type RegisterOption = { _id: string; name?: string };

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

type PerformanceRow = {
  employeeId: string;
  name?: string;
  username?: string;
  shifts?: number;
  totalMinutes?: number;
  ordersHandled?: number;
  salesTotal?: number;
  stockConsumedValue?: number;
};

export default function ShiftsPage() {
  const dispatch = useDispatch<AppDispatch>();
  const items = useSelector((s: RootState) => s.shift.items) as unknown as ShiftRow[];
  const performance = useSelector(
    (s: RootState) => s.shift.performance,
  ) as unknown as PerformanceRow[];

  type PageState = "loading" | "ready" | "error";
  const [pageState, setPageState] = useState<PageState>("loading");
  // `getPerformance` has no pending/fulfilled handling in the slice, so a
  // rejected slice `error` would survive a successful retry. Keep the
  // performance failure and its in-flight flag local so retry can clear them.
  const [performanceError, setPerformanceError] = useState<unknown>(null);
  // Starts true: the effect dispatches getPerformance on mount, and the first
  // paint must read «loading», not «empty».
  const [performancePending, setPerformancePending] = useState(true);
  // The shift list keeps its own failure too: the shared slice error is also
  // written by performance/open-shift/clock requests, and a performance
  // failure must not put a stale banner on the shift table.
  const [shiftsError, setShiftsError] = useState<unknown>(null);
  const employees = useSelector(
    (s: RootState) => s.employee.items,
  ) as unknown as EmployeeOption[];
  const registers = useSelector((s: RootState) => s.cashRegister.items) as RegisterOption[];
  const userRole = useSelector((s: RootState) => s.user.user?.role);
  const isEmployee = userRole === "employee";

  const itemsEmptyRef = useRef(true);
  itemsEmptyRef.current = items.length === 0;

  useEffect(() => {
    // Contract: these reads allow user/admin/employee; employee calls are
    // forced to the caller server-side, so no employeeId is ever sent here.
    if (itemsEmptyRef.current) setPageState("loading");
    setShiftsError(null);
    dispatch(getShifts())
      .unwrap()
      .then(() => setPageState("ready"))
      .catch((err) => {
        setShiftsError(err);
        if (itemsEmptyRef.current) setPageState("error");
      });
    setPerformancePending(true);
    dispatch(getPerformance())
      .unwrap()
      .catch((err) => setPerformanceError(err))
      .finally(() => setPerformancePending(false));
    dispatch(getCashRegisters());
    // The roster endpoint is owner/admin-only; an employee already gets their
    // own performance row and their linked registers.
    if (!isEmployee) dispatch(getEmployees());
  }, [dispatch, isEmployee]);

  const retryShifts = () => {
    const hasRows = items.length > 0;
    setShiftsError(null);
    if (!hasRows) setPageState("loading");
    dispatch(getShifts())
      .unwrap()
      .then(() => setPageState("ready"))
      .catch((err) => {
        setShiftsError(err);
        // With rows on screen the list stays (stale + warning); only an
        // empty list is replaced by the error state.
        if (!hasRows) setPageState("error");
      });
  };

  const retryPerformance = () => {
    setPerformanceError(null);
    setPerformancePending(true);
    dispatch(getPerformance())
      .unwrap()
      .catch((err) => setPerformanceError(err))
      .finally(() => setPerformancePending(false));
  };

  // One decision for loading / empty / error / stale (#100): a failed fetch
  // must never render as «دادهای وجود ندارد».
  const performanceState = classifyLoad({
    pending: performancePending,
    error: performanceError,
    count: performance.length,
  });

  const employeeName = (id?: string | null) => {
    if (!id) return "صاحب کسب‌وکار";
    const found = employees.find((employee) => employee._id === id);
    if (found) return found.name ?? found.username ?? "کارمند";
    const perf = performance.find((row) => row.employeeId === id);
    return perf?.name ?? "کارمند";
  };

  const registerName = (id?: string) => {
    if (!id) return "—";
    return (
      registers.find((register) => register._id === id)?.name ?? "—"
    );
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl md:text-3xl font-bold text-stone-900 dark:text-stone-100">
          {isEmployee ? "شیفت‌های من" : "شیفت‌ها و عملکرد"}
        </h1>
        <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
          {isEmployee
            ? "فقط شیفت‌های خودت را می‌بینی."
            : "فروش نقدی هر صندوق، اختلاف شمارش و عملکرد کارمندان."}
        </p>
      </div>

      <Card>
        <h2 className="text-lg font-semibold text-stone-900 dark:text-stone-100 mb-1">
          {isEmployee ? "عملکرد من" : "عملکرد کارمندان"}
        </h2>
        <p className="mb-4 text-xs text-stone-500 dark:text-stone-400">
          فروش عملکرد، مجموع سفارش‌هایی است که خود کارمند ثبت کرده (فارغ از
          روش پرداخت). فروش نقدی صندوق در جدول پایین جدا نشان داده می‌شود.
        </p>
        {performanceState === "loading" ? (
          <p className="text-stone-500 dark:text-stone-400 text-center py-6 text-sm">
            در حال بارگذاری...
          </p>
        ) : performanceState === "error" ? (
          <ErrorState
            compact
            message={loadErrorMessage(
              performanceError,
              "دریافت عملکرد کارمندان انجام نشد"
            )}
            onRetry={retryPerformance}
          />
        ) : performanceState === "empty" ? (
          <p className="text-stone-500 dark:text-stone-400 text-center py-6 text-sm">
            داده‌ای وجود ندارد.
          </p>
        ) : (
          <>
            {performanceState === "stale" && (
              <div className="mb-3">
                <StaleNotice onRetry={retryPerformance} />
              </div>
            )}
            {/* Desktop */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm text-right">
                <thead className="text-xs uppercase text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-white/10">
                  <tr>
                    <th className="px-4 py-3">کارمند</th>
                    <th className="px-4 py-3">شیفت‌ها</th>
                    <th className="px-4 py-3">مدت</th>
                    <th className="px-4 py-3">سفارش‌های فروش</th>
                    <th className="px-4 py-3">فروش</th>
                    <th className="px-4 py-3">مصرف انبار</th>
                  </tr>
                </thead>
                <tbody>
                  {performance.map((row) => (
                    <tr
                      key={row.employeeId}
                      className="border-b border-stone-100 dark:border-white/5 hover:bg-stone-50 dark:hover:bg-white/5 transition-colors motion-reduce:transition-none"
                    >
                      <td className="px-4 py-3">
                        <span className="block font-medium text-stone-900 dark:text-stone-100">
                          {row.name}
                        </span>
                        <span className="block text-xs text-stone-500 dark:text-stone-400" dir="ltr">
                          {row.username}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-stone-600 dark:text-stone-300">
                        {formatNumber(row.shifts ?? 0)}
                      </td>
                      <td className="px-4 py-3 text-stone-600 dark:text-stone-300">
                        {formatShiftDuration(row.totalMinutes)}
                      </td>
                      <td className="px-4 py-3 text-stone-600 dark:text-stone-300">
                        {formatNumber(row.ordersHandled ?? 0)}
                      </td>
                      <td className="px-4 py-3 text-stone-600 dark:text-stone-300">
                        {formatPrice(row.salesTotal ?? 0)}
                      </td>
                      <td className="px-4 py-3 text-stone-600 dark:text-stone-300">
                        {formatPrice(row.stockConsumedValue ?? 0)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Phone */}
            <div className="md:hidden space-y-2">
              {performance.map((row) => (
                <div
                  key={row.employeeId}
                  className="rounded-xl border border-stone-200 dark:border-white/10 p-3 space-y-2"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-stone-900 dark:text-stone-100">
                      {row.name}
                    </p>
                    <p className="text-xs text-stone-500 dark:text-stone-400" dir="ltr">
                      {row.username}
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-sm">
                    <Metric label="شیفت‌ها" value={formatNumber(row.shifts ?? 0)} />
                    <Metric label="مدت" value={formatShiftDuration(row.totalMinutes)} />
                    <Metric label="سفارش‌های فروش" value={formatNumber(row.ordersHandled ?? 0)} />
                    <Metric label="فروش" value={formatPrice(row.salesTotal ?? 0)} />
                  </div>
                  <Metric
                    label="مصرف انبار"
                    value={formatPrice(row.stockConsumedValue ?? 0)}
                  />
                </div>
              ))}
            </div>
          </>
        )}
      </Card>

      <Card>
        <div className="mb-4">
          <h2 className="text-lg font-semibold text-stone-900 dark:text-stone-100">
            شیفت‌های اخیر
          </h2>
          <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">
            «فروش نقدی» فقط پرداخت‌های نقدی است؛ کارت و نسیه در صندوق شمرده
            نمی‌شوند و در گزارش صندوق جدا هستند.
          </p>
        </div>
        {pageState === "error" && (
          <div className="text-center py-10 space-y-3">
            <p className="text-sm text-red-600 dark:text-red-400">
              {loadErrorMessage(shiftsError, "دریافت شیفت‌ها انجام نشد")}
            </p>
            <Button type="button" size="sm" onClick={retryShifts}>
              تلاش مجدد
            </Button>
          </div>
        )}
        {pageState !== "error" && items.length === 0 && pageState === "loading" && (
          <p className="text-sm text-stone-500 dark:text-stone-400 mb-3">
            در حال بارگذاری...
          </p>
        )}
        {pageState !== "error" && items.length === 0 && pageState !== "loading" && (
          <p className="text-stone-500 dark:text-stone-400 text-center py-6 text-sm">
            شیفتی ثبت نشده است.
          </p>
        )}
        {pageState !== "error" && items.length > 0 && (
          <>
            {shiftsError && (
              <div className="mb-3">
                <StaleNotice onRetry={retryShifts} />
              </div>
            )}
            {/* Desktop */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm text-right">
                <thead className="text-xs uppercase text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-white/10">
                  <tr>
                    <th className="px-4 py-3">کارمند / صندوق</th>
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
                  {items.map((shift) => (
                    <tr
                      key={shift._id}
                      className="border-b border-stone-100 dark:border-white/5 hover:bg-stone-50 dark:hover:bg-white/5 transition-colors motion-reduce:transition-none"
                    >
                      <td className="px-4 py-3">
                        <span className="block font-medium text-stone-900 dark:text-stone-100">
                          {employeeName(shift.employeeId)}
                        </span>
                        <span className="block text-xs text-stone-500 dark:text-stone-400">
                          {registerName(shift.cashRegisterId)}
                        </span>
                        {shift.notes && (
                          <span className="mt-1 block max-w-48 truncate text-xs text-stone-500 dark:text-stone-400">
                            {shift.notes}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-stone-600 dark:text-stone-300 whitespace-nowrap">
                        {formatFaDateTime(shift.clockInAt ?? undefined)}
                      </td>
                      <td className="px-4 py-3 text-stone-600 dark:text-stone-300 whitespace-nowrap">
                        {formatFaDateTime(shift.clockOutAt ?? undefined)}
                      </td>
                      <td className="px-4 py-3 text-stone-600 dark:text-stone-300">
                        {formatShiftDuration(shift.durationMinutes)}
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={SHIFT_STATUS_TONE[shift.status ?? ""] ?? "neutral"}>
                          {SHIFT_STATUS_LABEL[shift.status ?? ""] ?? shift.status}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-stone-600 dark:text-stone-300">
                        {formatPrice(shift.openingCash ?? 0)}
                      </td>
                      <td className="px-4 py-3 text-stone-600 dark:text-stone-300">
                        {formatPrice(shift.cashSalesTotal ?? 0)}
                      </td>
                      <td className="px-4 py-3 text-stone-600 dark:text-stone-300">
                        {formatPrice(shift.expectedCash ?? 0)}
                      </td>
                      <td className="px-4 py-3 text-stone-600 dark:text-stone-300">
                        {shift.closingCash === null || shift.closingCash === undefined
                          ? "—"
                          : formatPrice(shift.closingCash)}
                      </td>
                      <td className="px-4 py-3">
                        <ShiftVariance status={shift.status} discrepancy={shift.discrepancy} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Phone */}
            <div className="md:hidden space-y-2">
              {items.map((shift) => (
                <div
                  key={shift._id}
                  className="rounded-xl border border-stone-200 dark:border-white/10 p-3 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-stone-900 dark:text-stone-100">
                        {employeeName(shift.employeeId)}
                      </p>
                      <p className="text-xs text-stone-500 dark:text-stone-400">
                        {registerName(shift.cashRegisterId)}
                      </p>
                    </div>
                    <Badge tone={SHIFT_STATUS_TONE[shift.status ?? ""] ?? "neutral"}>
                      {SHIFT_STATUS_LABEL[shift.status ?? ""] ?? shift.status}
                    </Badge>
                  </div>
                  <p className="text-xs text-stone-500 dark:text-stone-400">
                    {formatFaDateTime(shift.clockInAt ?? undefined)} تا{" "}
                    {formatFaDateTime(shift.clockOutAt ?? undefined)}
                  </p>
                  <p className="text-xs text-stone-500 dark:text-stone-400">
                    مدت: {formatShiftDuration(shift.durationMinutes)}
                  </p>
                  <div className="grid grid-cols-2 gap-2 text-sm">
                    <Metric label="اولیه" value={formatPrice(shift.openingCash ?? 0)} />
                    <Metric
                      label="فروش نقدی"
                      value={formatPrice(shift.cashSalesTotal ?? 0)}
                    />
                    <Metric
                      label="مورد انتظار"
                      value={formatPrice(shift.expectedCash ?? 0)}
                    />
                    <Metric
                      label="شمارش‌شده"
                      value={
                        shift.closingCash === null || shift.closingCash === undefined
                          ? "—"
                          : formatPrice(shift.closingCash)
                      }
                    />
                  </div>
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-stone-500 dark:text-stone-400">اختلاف</span>
                    <ShiftVariance status={shift.status} discrepancy={shift.discrepancy} />
                  </div>
                  {shift.notes && (
                    <p className="text-xs text-stone-500 dark:text-stone-400">
                      {shift.notes}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </>
        )}
      </Card>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-stone-100 dark:bg-white/5 px-2 py-1.5 min-w-0">
      <span className="block text-xs text-stone-500 dark:text-stone-400">
        {label}
      </span>
      <span className="block truncate text-sm font-medium text-stone-900 dark:text-stone-100">
        {value}
      </span>
    </div>
  );
}
