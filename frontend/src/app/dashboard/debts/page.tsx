"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { CreditCard, RefreshCw, Search } from "lucide-react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  getDebtDetail,
  getDebts,
  settleDebt,
} from "@/store/customerDebt/action";
import { clearCurrent } from "@/store/customerDebt/customerDebtSlice";
import {
  settleDebtSchema,
  type SettleDebtInput,
  type SettleDebtValues,
} from "@/features/customer-debt/schemas";
import {
  DEBT_PAGE_SIZE,
  debtPageInfo,
} from "@/features/customer-debt/pagination";
import {
  classifyDebtsResult,
  debtsFailureView,
  initialDebtsView,
  type DebtsView,
} from "@/features/customer-debt/load-state";
import { formatFaDateTime } from "@/features/order/constants";
import { formatNumber, formatPrice } from "@/libs/price";
import { notifySuccess, notifyError } from "@/libs/toast";
import Modal from "@/components/Modal";
import Pagination from "@/components/dashboard/Pagination";
import PlanUpgradePrompt from "@/components/subscription/PlanUpgradePrompt";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import type { DsTone } from "@/libs/ds";
import { canUseCapability } from "@/features/employee/capabilities";

/** paid (zero balance) → success, any open balance → neutral. */
const debtTone = (balance: number): DsTone =>
  balance <= 0 ? "success" : "neutral";
const debtLabel = (balance: number) =>
  balance <= 0 ? "تسویه‌شده" : "بدهی";

export default function CustomerDebtsPage() {
  const dispatch = useAppDispatch();
  const { items, total, totals, pending, current } = useAppSelector(
    (s) => s.customerDebt,
  );
  const user = useAppSelector((s) => s.user.user);
  const canSettle = canUseCapability(user, "debts:write");

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [view, setView] = useState<DebtsView>(() =>
    initialDebtsView(items.length > 0),
  );
  // Page count comes from the server's real `total`, never items.length.
  const { totalPages, safePage } = debtPageInfo(total, DEBT_PAGE_SIZE, page);
  const [settleOrderId, setSettleOrderId] = useState<string | null>(null);

  const form = useForm<SettleDebtInput, unknown, SettleDebtValues>({
    resolver: zodResolver(settleDebtSchema),
    mode: "onChange",
    defaultValues: { orderId: "", amount: 1 },
  });

  const settleBalance = settleOrderId
    ? (items.find((d) => d.orderId === settleOrderId)?.balance ??
      current?.debt.balance ??
      0)
    : 0;

  useEffect(() => {
    // Reset the page in the same batch as the new query so one render fires
    // one request — never a fetch for the old page followed by a refetch.
    const t = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 400);
    return () => clearTimeout(t);
  }, [search]);

  const itemsEmptyRef = useRef(true);
  itemsEmptyRef.current = items.length === 0;

  const load = useCallback(() => {
    if (itemsEmptyRef.current) setView({ status: "loading" });
    dispatch(getDebts({ page: safePage, search: debouncedSearch || undefined }))
      .unwrap()
      .then(() => setView(classifyDebtsResult({ ok: true })))
      .catch((err) => {
        const hasRows = !itemsEmptyRef.current;
        if (hasRows) notifyError(err, "بروزرسانی بدهی‌ها انجام نشد");
        // With rows on screen the list stays visible (toast only); an empty
        // list is replaced by the classified failure.
        setView(debtsFailureView(err, hasRows));
      });
  }, [dispatch, safePage, debouncedSearch]);

  useEffect(() => {
    load();
  }, [load]);

  const openSettle = (orderId: string) => {
    if (!canSettle) return;
    setSettleOrderId(orderId);
    form.reset({ orderId, amount: 1 });
    dispatch(getDebtDetail(orderId))
      .unwrap()
      .catch((err) => notifyError(err, "دریافت جزئیات بدهی انجام نشد"));
  };

  const closeSettle = () => {
    setSettleOrderId(null);
    dispatch(clearCurrent());
  };

  const submitSettle = (values: SettleDebtValues) => {
    // HTML max= is advisory and bypassable — enforce the balance cap here so
    // an overpayment never reaches POST /order/debt/settle.
    if (values.amount > settleBalance) {
      form.setError("amount", {
        message: `مبلغ نمی‌تواند از مانده (${formatPrice(settleBalance)}) بیشتر باشد`,
      });
      return;
    }
    dispatch(settleDebt(values))
      .unwrap()
      .then((res) => {
        notifySuccess(res.message, "تسویه ثبت شد");
        closeSettle();
        // Balance updates immediately on the next list read.
        load();
      })
      .catch((err) => notifyError(err, "ثبت تسویه انجام نشد"));
  };

  return (
    <>
      <Modal
        isOpen={canSettle && !!settleOrderId}
        onClose={closeSettle}
        title="تسویه بدهی"
        maxWidth="max-w-md"
      >
        <form onSubmit={form.handleSubmit(submitSettle)} className="space-y-4">
          {current ? (
            <div className="rounded-xl border border-stone-200 dark:border-white/10 bg-stone-50 dark:bg-white/5 p-4 text-sm space-y-1">
              <p className="text-stone-600 dark:text-stone-300">
                مشتری:{" "}
                <span className="font-medium text-stone-900 dark:text-stone-100">
                  {current.order.customerName || current.debt.customerPhone}
                </span>
              </p>
              <p className="text-stone-600 dark:text-stone-300">
                سفارش:{" "}
                <span className="font-mono text-stone-900 dark:text-stone-100">
                  {current.order.orderNumber}
                </span>
              </p>
              <p className="text-stone-600 dark:text-stone-300">
                مانده:{" "}
                <span className="font-bold text-stone-900 dark:text-stone-100">
                  {formatPrice(current.debt.balance)}
                </span>
              </p>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                پرداخت‌شده {formatPrice(current.debt.paid)} از {formatPrice(current.debt.total)}
              </p>
            </div>
          ) : (
            <p className="text-sm text-stone-500 dark:text-stone-400">
              مانده: {formatPrice(settleBalance)}
            </p>
          )}
          <div className="flex flex-col space-y-1">
            <label
              htmlFor="settle-amount"
              className="text-sm font-medium text-stone-700 dark:text-stone-300"
            >
              مبلغ تسویه (تومان)
            </label>
            <input
              id="settle-amount"
              type="number"
              min={1}
              max={Math.max(1, settleBalance)}
              step={1}
              {...form.register("amount")}
              className="w-full py-2 px-3 rounded-lg border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none transition motion-reduce:transition-none text-sm text-stone-800 dark:text-stone-100"
            />
            {form.formState.errors.amount && (
              <p className="text-red-600 dark:text-red-400 text-sm">{form.formState.errors.amount.message}</p>
            )}
            <p className="text-xs text-stone-500 dark:text-stone-400">
              حداکثر {formatPrice(settleBalance)}
            </p>
          </div>
          {current && current.history.length > 0 && (
            <div className="space-y-2">
              <p className="text-sm font-medium text-stone-700 dark:text-stone-300">
                تاریخچه وضعیت
              </p>
              <ul className="max-h-32 overflow-y-auto space-y-1 text-xs text-stone-500 dark:text-stone-400">
                {current.history.slice(-5).map((h, i) => (
                  <li key={i}>
                    {h.from} → {h.to} — {formatFaDateTime(h.at, { monthName: true })}
                    {h.note ? ` — ${h.note}` : ""}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="flex justify-end gap-3 flex-wrap">
            <button
              type="button"
              onClick={closeSettle}
              className="px-4 py-2 text-sm rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-stone-700 dark:text-stone-200 hover:border-ember-500 transition motion-reduce:transition-none cursor-pointer"
            >
              انصراف
            </button>
            <Button
              type="submit"
              size="sm"
              disabled={form.formState.isSubmitting || pending}
            >
              {form.formState.isSubmitting ? "لطفا صبر کنید..." : "ثبت تسویه"}
            </Button>
          </div>
        </form>
      </Modal>

      <div className="space-y-6">
        {totals && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Card>
              <p className="text-sm text-stone-500 dark:text-stone-400">جمع مانده</p>
              <p className="mt-1 text-2xl font-bold text-stone-900 dark:text-stone-100">
                {formatPrice(totals.balance)}
              </p>
            </Card>
            <Card>
              <p className="text-sm text-stone-500 dark:text-stone-400">تعداد بدهکار</p>
              <p className="mt-1 text-2xl font-bold text-stone-900 dark:text-stone-100">
                {formatNumber(totals.count)}
              </p>
            </Card>
            <Card>
              <p className="text-sm text-stone-500 dark:text-stone-400">پرداخت‌شده</p>
              <p className="mt-1 text-2xl font-bold text-stone-900 dark:text-stone-100">
                {formatPrice(totals.paid)}
              </p>
            </Card>
          </div>
        )}

        <Card>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
            <h1 className="text-lg font-bold text-stone-900 dark:text-stone-100 flex items-center gap-2">
              <CreditCard size={20} className="text-ember-600 dark:text-ember-200" />
              بدهی مشتریان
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
            <div className="relative w-full sm:w-1/2">
              <Search
                size={18}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 dark:text-stone-500"
              />
              <input
                type="text"
                placeholder="جستجو با نام، تلفن یا شماره سفارش..."
                aria-label="جستجوی بدهی‌ها"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-4 pr-10 py-2 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none text-sm text-stone-800 dark:text-stone-100"
              />
            </div>
          </div>

          {view.status === "plan-limit" ? (
            <PlanUpgradePrompt
              title="بدهی مشتریان در پلن فعلی فعال نیست"
              description="برای مشاهده و تسویه بدهی مشتریان، پلن اشتراک خود را ارتقا دهید."
              requiredPlan={view.requiredPlan}
            />
          ) : view.status === "loading" ? (
            <p className="text-center py-10 text-sm text-stone-500 dark:text-stone-400">
              در حال دریافت...
            </p>
          ) : view.status === "error" ? (
            <div className="text-center py-10 space-y-3">
              <p className="text-sm text-red-600 dark:text-red-400">
                {view.message}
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
                    <th className="px-4 py-3">مشتری</th>
                    <th className="px-4 py-3 text-center">سفارش</th>
                    <th className="px-4 py-3 text-center">جمع</th>
                    <th className="px-4 py-3 text-center">مانده بدهی</th>
                    <th className="px-4 py-3 text-center">وضعیت</th>
                    <th className="px-4 py-3 text-center">اکشن</th>
                  </tr>
                </thead>
                <tbody>
                  {items.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="text-center py-6 text-stone-500 dark:text-stone-400">
                        بدهی بازی پیدا نشد
                      </td>
                    </tr>
                  ) : (
                    items.map((d) => (
                      <tr
                        key={d.orderId}
                        className="border-b border-stone-100 dark:border-white/5 hover:bg-stone-50 dark:hover:bg-white/5 transition-colors motion-reduce:transition-none"
                      >
                        <td className="px-4 py-3">
                          <span className="block text-stone-900 dark:text-stone-100">
                            {d.customerName || "—"}
                          </span>
                          <span dir="ltr" className="block text-xs text-stone-500 dark:text-stone-400">
                            {d.customerPhone}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-center font-mono text-stone-600 dark:text-stone-300">
                          {d.orderNumber}
                        </td>
                        <td className="px-4 py-3 text-center text-stone-600 dark:text-stone-300">
                          {formatPrice(d.total)}
                        </td>
                        <td className="px-4 py-3 text-center font-bold text-stone-900 dark:text-stone-100">
                          {formatPrice(d.balance)}
                        </td>
                        <td className="px-4 py-3 text-center">
                          <Badge tone={debtTone(d.balance)}>
                            {debtLabel(d.balance)}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-center">
                          {canSettle ? (
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => openSettle(d.orderId)}
                              disabled={d.balance <= 0}
                            >
                              تسویه
                            </Button>
                          ) : (
                            <span className="text-stone-400 dark:text-stone-500">
                              فقط مشاهده
                            </span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
              <Pagination
                currentPage={safePage}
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
