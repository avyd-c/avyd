"use client";

import { useEffect, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Percent, Wallet } from "lucide-react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { getDebtDetail, settleDebt } from "@/store/customerDebt/action";
import {
  settleDebtSchema,
  type CustomerDebtDetailType,
  type SettleDebtInput,
  type SettleDebtValues,
} from "@/features/customer-debt/schemas";
import {
  debtProgressPercent,
  settleQuickAmount,
} from "@/features/customer-debt/display";
import { formatFaDateTime, orderStatusLabel } from "@/features/order/constants";
import { formatPrice } from "@/libs/price";
import { notifyError, notifySuccess } from "@/libs/toast";
import Modal from "@/components/Modal";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { cn } from "@/libs/utils";

export interface SettleDebtModalProps {
  /** The order whose debt is settled; null keeps the modal closed. */
  orderId: string | null;
  /** Known at the call site (the row's balance) — paints instantly. */
  balance?: number;
  total?: number;
  paid?: number;
  customerName?: string;
  customerPhone?: string;
  orderNumber?: string;
  onClose: () => void;
  /** Fired once the settlement is recorded; the caller refetches its list. */
  onSettled: () => void;
}

/**
 * The one settle dialog for every debts surface (the debts page and the
 * customer profile). Opens pre-filled with the *whole* balance — settling
 * fully is the common case — with one-tap quick amounts, a live formatted
 * preview of what was typed and what would remain, and the paid progress.
 */
export default function SettleDebtModal({
  orderId,
  balance: knownBalance,
  total: knownTotal,
  paid: knownPaid,
  customerName,
  customerPhone,
  orderNumber,
  onClose,
  onSettled,
}: SettleDebtModalProps) {
  const dispatch = useAppDispatch();
  const pending = useAppSelector((s) => s.customerDebt.pending);
  const [detail, setDetail] = useState<CustomerDebtDetailType | null>(null);

  const form = useForm<SettleDebtInput, unknown, SettleDebtValues>({
    resolver: zodResolver(settleDebtSchema),
    mode: "onChange",
    defaultValues: { orderId: "", amount: 1 },
  });

  const open = !!orderId;
  const balance = detail?.debt.balance ?? knownBalance ?? 0;
  const total = detail?.debt.total ?? knownTotal ?? 0;
  const paid = detail?.debt.paid ?? knownPaid ?? 0;
  const watchedRaw = useWatch({ control: form.control, name: "amount" });
  const watchedAmount = Number(watchedRaw ?? 0) || 0;
  const remainingAfter = Math.max(0, balance - watchedAmount);

  useEffect(() => {
    if (!orderId) return;
    setDetail(null);
    // Pre-fill with the whole known balance; the detail read below corrects
    // it if the row moved underneath us.
    form.reset({ orderId, amount: Math.max(1, knownBalance ?? 1) });
    let cancelled = false;
    dispatch(getDebtDetail(orderId))
      .unwrap()
      .then((payload) => {
        if (cancelled) return;
        const data = (payload as { data?: CustomerDebtDetailType })?.data;
        if (data) {
          setDetail(data);
          form.reset({ orderId, amount: Math.max(1, data.debt.balance) });
        }
      })
      .catch((err) => {
        if (!cancelled) notifyError(err, "دریافت جزئیات بدهی انجام نشد");
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId, dispatch]);

  const submit = async (values: SettleDebtValues) => {
    // HTML max= is advisory and bypassable — enforce the balance cap here so
    // an overpayment never reaches POST /order/debt/settle.
    if (values.amount > balance) {
      form.setError("amount", {
        message: `مبلغ نمی‌تواند از مانده (${formatPrice(balance)}) بیشتر باشد`,
      });
      return;
    }
    try {
      const res = await dispatch(settleDebt(values)).unwrap();
      notifySuccess(res.message, "تسویه ثبت شد");
      onSettled();
      onClose();
    } catch (err) {
      notifyError(err, "ثبت تسویه انجام نشد");
    }
  };

  const name = detail?.order.customerName || customerName || "—";
  const phone = detail?.debt.customerPhone || customerPhone || "";
  const number =
    detail?.order.orderNumber || orderNumber || "";

  return (
    <Modal isOpen={open} onClose={onClose} title="تسویه بدهی" maxWidth="max-w-md" mobileSheet>
      <form onSubmit={form.handleSubmit(submit)} className="space-y-4">
        <div className="rounded-xl border border-stone-200 dark:border-white/10 bg-stone-50 dark:bg-white/5 p-4 text-sm space-y-2">
          <p className="flex items-center justify-between gap-2 text-stone-600 dark:text-stone-300">
            <span>مشتری</span>
            <span className="font-medium text-stone-900 dark:text-stone-100 truncate">
              {name}
              {phone ? (
                <span dir="ltr" className="ms-2 text-xs font-normal text-stone-500 dark:text-stone-400">
                  {phone}
                </span>
              ) : null}
            </span>
          </p>
          {number && (
            <p className="flex items-center justify-between gap-2 text-stone-600 dark:text-stone-300">
              <span>شماره سفارش</span>
              <span dir="ltr" className="font-mono text-stone-900 dark:text-stone-100">
                {number}
              </span>
            </p>
          )}
          <p className="flex items-center justify-between gap-2 text-stone-600 dark:text-stone-300">
            <span>مانده بدهی</span>
            <span className="font-bold text-stone-900 dark:text-stone-100">
              {formatPrice(balance)}
            </span>
          </p>
          {total > 0 && (
            <div className="space-y-1 pt-1">
              <div
                className="h-2 rounded-full bg-stone-200 dark:bg-white/10 overflow-hidden"
                role="progressbar"
                aria-valuenow={debtProgressPercent(total, paid)}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="درصد پرداخت‌شده"
              >
                <div
                  className="h-full rounded-full bg-ember-500 transition-all motion-reduce:transition-none"
                  style={{ width: `${debtProgressPercent(total, paid)}%` }}
                />
              </div>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                پرداخت‌شده {formatPrice(paid)} از {formatPrice(total)}
              </p>
            </div>
          )}
        </div>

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
            inputMode="numeric"
            min={1}
            max={Math.max(1, balance)}
            step={1}
            aria-required="true"
            {...form.register("amount")}
            className="w-full py-2 px-3 rounded-xl border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none transition motion-reduce:transition-none text-sm text-stone-800 dark:text-stone-100"
          />
          {form.formState.errors.amount ? (
            <p className="text-red-600 dark:text-red-400 text-sm">
              {form.formState.errors.amount.message}
            </p>
          ) : (
            <p className="text-xs text-stone-500 dark:text-stone-400">
              {watchedAmount > 0
                ? remainingAfter > 0
                  ? `${formatPrice(watchedAmount)} — مانده پس از پرداخت: ${formatPrice(remainingAfter)}`
                  : `${formatPrice(watchedAmount)} — بدهی کامل تسویه می‌شود`
                : `حداکثر ${formatPrice(balance)}`}
            </p>
          )}
        </div>

        <div className="flex flex-wrap gap-2" role="group" aria-label="مبلغ‌های سریع">
          <button
            type="button"
            onClick={() =>
              form.setValue("amount", settleQuickAmount(balance, "full"), {
                shouldValidate: true,
              })
            }
            className={cn(
              "inline-flex items-center gap-1.5 min-h-9 px-3 rounded-xl text-sm transition motion-reduce:transition-none cursor-pointer active:scale-[0.98] motion-reduce:active:scale-100",
              watchedAmount === balance && balance > 0
                ? "bg-ember-500 text-white"
                : "border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-stone-700 dark:text-stone-200 hover:border-ember-500",
            )}
          >
            <Wallet size={16} />
            تسویه کامل
          </button>
          <button
            type="button"
            onClick={() =>
              form.setValue("amount", settleQuickAmount(balance, "half"), {
                shouldValidate: true,
              })
            }
            className={cn(
              "inline-flex items-center gap-1.5 min-h-9 px-3 rounded-xl text-sm transition motion-reduce:transition-none cursor-pointer active:scale-[0.98] motion-reduce:active:scale-100",
              watchedAmount === settleQuickAmount(balance, "half") &&
                watchedAmount !== balance
                ? "bg-ember-500 text-white"
                : "border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-stone-700 dark:text-stone-200 hover:border-ember-500",
            )}
          >
            <Percent size={16} />
            نصف مانده
          </button>
        </div>

        {detail && detail.history.length > 0 && (
          <div className="space-y-2">
            <p className="text-sm font-medium text-stone-700 dark:text-stone-300">
              تاریخچه وضعیت سفارش
            </p>
            <ul className="max-h-32 overflow-y-auto space-y-1 text-xs text-stone-500 dark:text-stone-400">
              {detail.history.slice(-5).map((h, i) => (
                <li key={i}>
                  {orderStatusLabel(h.from)} ← {orderStatusLabel(h.to)} —{" "}
                  {formatFaDateTime(h.at, { monthName: true })}
                  {h.note ? ` — ${h.note}` : ""}
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex justify-end gap-3 flex-wrap">
          <button
            type="button"
            onClick={onClose}
            className="min-h-9 px-4 py-2 text-sm rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-stone-700 dark:text-stone-200 hover:border-ember-500 transition motion-reduce:transition-none cursor-pointer"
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
  );
}
