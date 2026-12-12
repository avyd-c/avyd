"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { useDispatch, useSelector } from "react-redux";
import { AppDispatch, RootState } from "@/store";
import { getCashRegisters, createCashRegister, deleteCashRegister } from "@/store/cashRegister/action";
import { getCurrentPlan } from "@/store/subscription/action";
import { getShiftReport } from "@/store/shift/action";
import { notifySuccess, notifyError } from "@/libs/toast";
import { isCounterAllowed, canCreateCounter, upgradeTargetForCounter } from "@/store/subscription/format";
import { formatFaDateTime } from "@/features/order/constants";
import { formatNumber, formatPrice } from "@/libs/price";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { ErrorState, StaleNotice } from "@/components/ErrorState";
import { loadErrorMessage } from "@/features/dashboard/load-state";
import ConfirmDialog from "@/components/ConfirmDialog";
import Modal from "@/components/Modal";
import PlanUpgradePrompt from "@/components/subscription/PlanUpgradePrompt";

const INPUT_CLASS =
  "w-full py-2 px-3 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none text-sm text-stone-800 dark:text-stone-100 transition motion-reduce:transition-none";

export default function CashRegistersPage() {
  const dispatch = useDispatch<AppDispatch>();
  const items = useSelector((s: RootState) => s.cashRegister.items);
  const pending = useSelector((s: RootState) => s.cashRegister.pending);
  const current = useSelector((s: RootState) => s.subscription.current);
  const plans = useSelector((s: RootState) => s.subscription.plans);
  const report = useSelector((s: RootState) => s.shift.report);
  const reportPending = useSelector((s: RootState) => s.shift.reportPending);
  const [name, setName] = useState("");
  const [location, setLocation] = useState("");
  const [reportRegisterId, setReportRegisterId] = useState<string | null>(null);
  // A failed report fetch must not render as «جلسه‌ای ثبت نشده است.» (#100).
  const [reportError, setReportError] = useState<unknown>(null);
  // The register list keeps its own failure: `getRegisterReport.rejected`
  // also writes the shared slice error, and a failed report must not make
  // the table claim it is stale (and its retry must reload the list, not
  // the report).
  const [registersError, setRegistersError] = useState<unknown>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  type PageState = "loading" | "ready" | "error";
  const [pageState, setPageState] = useState<PageState>("loading");
  // Local in-flight guard: s.cashRegister.pending only tracks reads, not
  // create/delete — without this a double-click double-submits silently.
  const [busy, setBusy] = useState(false);

  const itemsEmptyRef = useRef(true);
  itemsEmptyRef.current = items.length === 0;

  useEffect(() => {
    if (itemsEmptyRef.current) setPageState("loading");
    setRegistersError(null);
    dispatch(getCashRegisters())
      .unwrap()
      .then(() => setPageState("ready"))
      .catch((err) => {
        setRegistersError(err);
        if (itemsEmptyRef.current) setPageState("error");
      });
    dispatch(getCurrentPlan());
  }, [dispatch]);

  useEffect(() => {
    if (reportRegisterId) {
      setReportError(null);
      dispatch(getShiftReport({ cashRegisterId: reportRegisterId }))
        .unwrap()
        .catch((err) => setReportError(err));
    }
  }, [dispatch, reportRegisterId]);

  const retryReport = () => {
    if (!reportRegisterId) return;
    setReportError(null);
    dispatch(getShiftReport({ cashRegisterId: reportRegisterId }))
      .unwrap()
      .catch((err) => setReportError(err));
  };

  const retryRegisters = () => {
    const hasRows = items.length > 0;
    setRegistersError(null);
    if (!hasRows) setPageState("loading");
    dispatch(getCashRegisters())
      .unwrap()
      .then(() => setPageState("ready"))
      .catch((err) => {
        setRegistersError(err);
        // Rows already on screen stay visible (stale + warning).
        if (!hasRows) setPageState("error");
      });
  };

  const limits = current?.plan?.limits;
  const usage = current?.usage;
  const allowed = isCounterAllowed(limits, "cashRegisters");
  const canCreate = allowed && canCreateCounter(limits, "cashRegisters", usage?.cashRegisters ?? 0);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const res = await dispatch(createCashRegister({ name, location })).unwrap();
      notifySuccess(res.message, "صندوق با موفقیت ایجاد شد");
      setName("");
      setLocation("");
      retryRegisters();
      dispatch(getCurrentPlan());
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteId || busy) return;
    setBusy(true);
    try {
      const res = await dispatch(deleteCashRegister(deleteId)).unwrap();
      notifySuccess(res.message, "صندوق حذف شد");
      retryRegisters();
      dispatch(getCurrentPlan());
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
      setDeleteId(null);
    }
  };

  // The plan gate and the ready view are the same route; one heading literal
  // keeps it at exactly one H1 whichever branch renders.
  const pageTitle = (
    <h1 className="text-2xl md:text-3xl font-bold text-stone-900 dark:text-stone-100 min-w-0">
      صندوق‌ها
    </h1>
  );

  if (!allowed) {
    return (
      <div className="p-4 md:p-8 max-w-5xl mx-auto space-y-6">
        {pageTitle}
        <PlanUpgradePrompt
          title="صندوق‌ها در پلن فعلی شما فعال نیست"
          description="برای ساخت و مدیریت صندوق‌ها، پلن اشتراک خود را ارتقا دهید."
          requiredPlan={upgradeTargetForCounter(plans, "cashRegisters")}
        />
      </div>
    );
  }

  return (
    <>
      <ConfirmDialog
        isOpen={!!deleteId}
        title="حذف صندوق"
        description="صندوق حذف می‌شود. ادامه می‌دهید؟"
        confirmText="بله، حذف کن"
        cancelText="لغو"
        pending={busy}
        onConfirm={confirmDelete}
        onCancel={() => setDeleteId(null)}
      />
      <Modal
        isOpen={!!reportRegisterId}
        onClose={() => setReportRegisterId(null)}
        title="جلسات صندوق"
        maxWidth="max-w-2xl"
        mobileSheet
      >
        <div className="space-y-4">
          {reportRegisterId && (
            <div className="flex justify-end">
              <Link
                href={`/dashboard/cash-registers/${reportRegisterId}/report`}
                className="text-sm text-ember-600 dark:text-ember-200 hover:underline transition-colors motion-reduce:transition-none"
              >
                گزارش کامل فروش و پرداخت
              </Link>
            </div>
          )}
          {reportError ? (
            <ErrorState
              compact
              message={loadErrorMessage(
                reportError,
                "دریافت جلسات صندوق انجام نشد"
              )}
              onRetry={retryReport}
            />
          ) : (
            <>
          {reportPending && (
            <p className="text-sm text-stone-500 dark:text-stone-400">
              در حال بارگذاری...
            </p>
          )}

          {report?.totals && !reportPending && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-sm">
              <div>
                <span className="text-stone-500 dark:text-stone-400">تعداد جلسات</span>
                <p className="font-bold text-stone-900 dark:text-stone-100 mt-1">
                  {formatNumber(report.totals.sessions ?? 0)}
                </p>
              </div>
              <div>
                <span className="text-stone-500 dark:text-stone-400">فروش نقدی</span>
                <p className="font-bold text-stone-900 dark:text-stone-100 mt-1">
                  {formatPrice(report.totals.cashSalesTotal ?? 0)}
                </p>
              </div>
              <div>
                <span className="text-stone-500 dark:text-stone-400">مورد انتظار</span>
                <p className="font-bold text-stone-900 dark:text-stone-100 mt-1">
                  {formatPrice(report.totals.expectedCash ?? 0)}
                </p>
              </div>
              <div>
                <span className="text-stone-500 dark:text-stone-400">اختلاف کل</span>
                <p
                  className={`font-bold mt-1 ${
                    Number(report.totals.discrepancy ?? 0) === 0
                      ? "text-green-600 dark:text-green-400"
                      : "text-red-600 dark:text-red-400"
                  }`}
                >
                  {formatPrice(report.totals.discrepancy ?? 0)}
                </p>
              </div>
            </div>
          )}

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm text-right">
              <thead className="text-xs uppercase text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-white/10">
                <tr>
                  <th className="px-4 py-3">شروع</th>
                  <th className="px-4 py-3">پایان</th>
                  <th className="px-4 py-3">اولیه</th>
                  <th className="px-4 py-3">شمارش‌شده</th>
                  <th className="px-4 py-3">مورد انتظار</th>
                  <th className="px-4 py-3">اختلاف</th>
                </tr>
              </thead>
              <tbody>
                {!reportPending &&
                  (report?.items ?? []).map((s) => {
                    const r = s as unknown as {
                      _id: string;
                      clockInAt?: string;
                      clockOutAt?: string;
                      openingCash?: number;
                      closingCash?: number;
                      expectedCash?: number;
                      discrepancy?: number;
                    };
                    const diff = Number(r.discrepancy ?? 0);
                    return (
                      <tr
                        key={r._id}
                        className="border-b border-stone-100 dark:border-white/5 hover:bg-stone-50 dark:hover:bg-white/5 transition-colors motion-reduce:transition-none"
                      >
                        <td className="px-4 py-3 text-stone-800 dark:text-stone-100 whitespace-nowrap">
                          {formatFaDateTime(r.clockInAt)}
                        </td>
                        <td className="px-4 py-3 text-stone-800 dark:text-stone-100 whitespace-nowrap">
                          {formatFaDateTime(r.clockOutAt)}
                        </td>
                        <td className="px-4 py-3 text-stone-600 dark:text-stone-300">
                          {formatPrice(r.openingCash ?? 0)}
                        </td>
                        <td className="px-4 py-3 text-stone-600 dark:text-stone-300">
                          {formatPrice(r.closingCash ?? 0)}
                        </td>
                        <td className="px-4 py-3 text-stone-600 dark:text-stone-300">
                          {formatPrice(r.expectedCash ?? 0)}
                        </td>
                        <td
                          className={`px-4 py-3 font-semibold ${
                            diff === 0
                              ? "text-green-600 dark:text-green-400"
                              : "text-red-600 dark:text-red-400"
                          }`}
                        >
                          {formatPrice(diff)}
                        </td>
                      </tr>
                    );
                  })}
                {(report?.items ?? []).length === 0 && !reportPending && (
                  <tr>
                    <td
                      colSpan={6}
                      className="text-center py-6 text-stone-500 dark:text-stone-400"
                    >
                      جلسه‌ای ثبت نشده است.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="md:hidden space-y-2">
            {!reportPending && (report?.items ?? []).map((s) => {
              const r = s as unknown as {
                _id: string;
                clockInAt?: string;
                clockOutAt?: string;
                openingCash?: number;
                closingCash?: number;
                expectedCash?: number;
                discrepancy?: number;
              };
              const diff = Number(r.discrepancy ?? 0);
              return (
                <div
                  key={r._id}
                  className="rounded-xl border border-stone-200 dark:border-white/10 p-3 space-y-2"
                >
                  <p className="text-xs text-stone-500 dark:text-stone-400">
                    {formatFaDateTime(r.clockInAt)} تا {formatFaDateTime(r.clockOutAt)}
                  </p>
                  <div className="grid grid-cols-2 gap-2 text-sm">
                    <div>
                      <span className="text-xs text-stone-500 dark:text-stone-400">اولیه</span>
                      <p className="font-medium text-stone-900 dark:text-stone-100">
                        {formatPrice(r.openingCash ?? 0)}
                      </p>
                    </div>
                    <div>
                      <span className="text-xs text-stone-500 dark:text-stone-400">شمارش‌شده</span>
                      <p className="font-medium text-stone-900 dark:text-stone-100">
                        {formatPrice(r.closingCash ?? 0)}
                      </p>
                    </div>
                    <div>
                      <span className="text-xs text-stone-500 dark:text-stone-400">مورد انتظار</span>
                      <p className="font-medium text-stone-900 dark:text-stone-100">
                        {formatPrice(r.expectedCash ?? 0)}
                      </p>
                    </div>
                    <div>
                      <span className="text-xs text-stone-500 dark:text-stone-400">اختلاف</span>
                      <p
                        className={`font-semibold ${
                          diff === 0
                            ? "text-green-600 dark:text-green-400"
                            : "text-red-600 dark:text-red-400"
                        }`}
                      >
                        {formatPrice(diff)}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
            {(report?.items ?? []).length === 0 && !reportPending && (
              <p className="text-center py-6 text-sm text-stone-500 dark:text-stone-400">
                جلسه‌ای ثبت نشده است.
              </p>
            )}
          </div>
            </>
          )}
        </div>
      </Modal>

      <div className="space-y-6">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          {pageTitle}
          <span className="text-sm text-stone-500 dark:text-stone-400">
            {formatNumber(usage?.cashRegisters ?? 0)} از{" "}
            {formatNumber(limits?.cashRegisters ?? "∞")}
          </span>
        </div>

        <Card>
          <h2 className="text-lg font-semibold text-stone-900 dark:text-stone-100 mb-4">
            افزودن صندوق
          </h2>
          <form onSubmit={handleCreate} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                className={INPUT_CLASS}
                placeholder="نام صندوق"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <input
                className={INPUT_CLASS}
                placeholder="محل (اختیاری)"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
              />
            </div>
            <Button
              type="submit"
              disabled={!canCreate || pending || busy}
              className="w-full sm:w-auto gap-2"
            >
              <Plus size={18} />
              {busy ? "لطفا صبر کنید..." : "افزودن صندوق"}
            </Button>
          </form>
        </Card>

        <Card>
          {pageState === "error" ? (
            <div className="text-center py-10 space-y-3">
              <p className="text-sm text-red-600 dark:text-red-400">
                {loadErrorMessage(registersError, "دریافت صندوق‌ها انجام نشد")}
              </p>
              <Button type="button" size="sm" onClick={retryRegisters}>
                تلاش مجدد
              </Button>
            </div>
          ) : items.length === 0 ? (
            <p className="text-stone-500 dark:text-stone-400 text-center py-6 text-sm">
              {pageState === "loading"
                ? "در حال دریافت..."
                : "صندوقی ثبت نشده است."}
            </p>
          ) : (
            <>
              {registersError && (
                <div className="mb-3">
                  <StaleNotice onRetry={retryRegisters} />
                </div>
              )}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-sm text-right">
                  <thead className="text-xs uppercase text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-white/10">
                    <tr>
                      <th className="px-4 py-3">نام</th>
                      <th className="px-4 py-3">محل</th>
                      <th className="px-4 py-3">عملیات</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((c: { _id: string; name?: string; location?: string }) => (
                      <tr
                        key={c._id}
                        className="border-b border-stone-100 dark:border-white/5 hover:bg-stone-50 dark:hover:bg-white/5 transition-colors motion-reduce:transition-none"
                      >
                        <td className="px-4 py-3 font-medium text-stone-900 dark:text-stone-100">
                          {c.name}
                        </td>
                        <td className="px-4 py-3 text-stone-600 dark:text-stone-300">
                          {c.location || "—"}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex gap-1 flex-wrap">
                            <Link
                              href={`/dashboard/cash-registers/${c._id}/report`}
                              className="px-2 py-1 rounded-lg text-sm text-ember-600 dark:text-ember-200 hover:bg-ember-500/10 transition motion-reduce:transition-none"
                            >
                              گزارش فروش
                            </Link>
                            <button
                              type="button"
                              onClick={() => setReportRegisterId(c._id)}
                              className="px-2 py-1 rounded-lg text-sm text-ember-600 dark:text-ember-200 hover:bg-ember-500/10 transition motion-reduce:transition-none cursor-pointer"
                            >
                              جلسات
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteId(c._id)}
                              className="px-2 py-1 rounded-lg text-sm text-red-600 dark:text-red-400 hover:bg-red-500/10 transition motion-reduce:transition-none cursor-pointer"
                            >
                              حذف
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="md:hidden space-y-2">
                {items.map((c: { _id: string; name?: string; location?: string }) => (
                  <div
                    key={c._id}
                    className="rounded-xl border border-stone-200 dark:border-white/10 p-3 space-y-2"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-stone-900 dark:text-stone-100">
                        {c.name}
                      </p>
                      <p className="text-xs text-stone-500 dark:text-stone-400">
                        {c.location || "بدون محل"}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2 border-t border-stone-100 dark:border-white/5 pt-2">
                      <Link
                        href={`/dashboard/cash-registers/${c._id}/report`}
                        className="px-2 py-1 rounded-lg text-sm text-ember-600 dark:text-ember-200 hover:bg-ember-500/10 transition motion-reduce:transition-none"
                      >
                        گزارش فروش
                      </Link>
                      <button
                        type="button"
                        onClick={() => setReportRegisterId(c._id)}
                        className="px-2 py-1 rounded-lg text-sm text-ember-600 dark:text-ember-200 hover:bg-ember-500/10 transition motion-reduce:transition-none cursor-pointer"
                      >
                        جلسات
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteId(c._id)}
                        className="px-2 py-1 rounded-lg text-sm text-red-600 dark:text-red-400 hover:bg-red-500/10 transition motion-reduce:transition-none cursor-pointer"
                      >
                        حذف
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </Card>
      </div>
    </>
  );
}
