"use client";

import { useEffect, useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ChevronDown } from "lucide-react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { getDebtDetail, settleDebt } from "@/store/customerDebt/action";
import {
  settleDebtFormSchema,
  type CustomerDebtDetailType,
  type SettleAmountMode,
  type SettleDebtFormInput,
  type SettleDebtFormValues,
  type SettleDebtMethod,
  type SettleDebtResultType,
} from "@/features/customer-debt/schemas";
import {
  balanceAfter,
  debtProgressPercent,
  isSettleMethod,
  isUnknownSettleOutcome,
  methodLabel,
  settleAmountFor,
  shouldRotateKey,
  validateSettleAmount,
  type SettleAttempt,
} from "@/features/customer-debt/display";
import { formatFaDateTime, orderStatusLabel } from "@/features/order/constants";
import { formatGroupedInput, formatPrice } from "@/libs/price";
import { notifyError, notifySuccess } from "@/libs/toast";
import Modal from "@/components/Modal";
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
 * customer profile). Nothing is pre-filled: the owner picks «کل مانده» or
 * types «مبلغ دلخواه», chooses how the money was received, and the modal
 * re-reads the balance right before submitting — a changed balance resets
 * the selection instead of submitting silently. The idempotency key rotates
 * per `shouldRotateKey`: an identical retry after an unknown outcome reuses
 * it (replay, never double-collect), while a changed amount/method, a
 * definite rejection, or a balance-changed reset mints a fresh one.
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
  const [balanceNotice, setBalanceNotice] = useState<number | null>(null);
  const [submitUnknown, setSubmitUnknown] = useState(false);
  const idempotencyKeyRef = useRef<string | null>(null);
  /** The last dispatched attempt + its key, for the rotation decision. */
  const lastAttemptRef = useRef<SettleAttempt | null>(null);

  const form = useForm<SettleDebtFormInput, unknown, SettleDebtFormValues>({
    resolver: zodResolver(settleDebtFormSchema),
    mode: "onChange",
    defaultValues: { orderId: "", mode: undefined, customAmount: "", method: undefined },
  });

  const open = !!orderId;
  const balance = detail?.debt.balance ?? knownBalance ?? 0;
  const total = detail?.debt.total ?? knownTotal ?? 0;
  const paid = detail?.debt.paid ?? knownPaid ?? 0;
  const watchedMode = useWatch({ control: form.control, name: "mode" });
  const watchedCustom = useWatch({ control: form.control, name: "customAmount" }) ?? "";
  const watchedMethod = useWatch({ control: form.control, name: "method" });
  const amount = settleAmountFor({
    mode: watchedMode ?? null,
    custom: watchedCustom,
    balance,
  });
  const busy = pending || form.formState.isSubmitting;
  const payments = detail?.payments ?? [];

  useEffect(() => {
    if (!orderId) return;
    setDetail(null);
    setBalanceNotice(null);
    setSubmitUnknown(false);
    idempotencyKeyRef.current = null;
    lastAttemptRef.current = null;
    // No pre-fill: the amount starts unselected and the custom box empty.
    form.reset({
      orderId,
      mode: undefined,
      customAmount: "",
      method: undefined,
    });
    let cancelled = false;
    dispatch(getDebtDetail(orderId))
      .unwrap()
      .then((payload) => {
        if (cancelled) return;
        const data = (payload as { data?: CustomerDebtDetailType })?.data;
        if (data) setDetail(data);
      })
      .catch((err) => {
        if (!cancelled) notifyError(err, "دریافت جزئیات بدهی انجام نشد");
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId, dispatch]);

  /** Manual close mints the next session a fresh key (success does too). */
  const handleClose = () => {
    idempotencyKeyRef.current = null;
    lastAttemptRef.current = null;
    setSubmitUnknown(false);
    onClose();
  };

  const mintIdempotencyKey = () =>
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

  /**
   * The key for this submit: the previous attempt's key only for an
   * identical retry (`shouldRotateKey`); a fresh mint on any amount/method
   * change, after a definite rejection, or with no previous attempt.
   */
  const resolveIdempotencyKey = (attempt: {
    amount: number;
    method: SettleDebtMethod;
  }) => {
    const prev = lastAttemptRef.current;
    if (prev && !shouldRotateKey(prev, attempt)) {
      idempotencyKeyRef.current = prev.key;
      return prev.key;
    }
    const key = mintIdempotencyKey();
    idempotencyKeyRef.current = key;
    return key;
  };

  /** Drop the stored key + attempt so the next submit mints fresh. */
  const clearIdempotency = () => {
    idempotencyKeyRef.current = null;
    lastAttemptRef.current = null;
  };

  const pickMode = (mode: SettleAmountMode) => {
    setBalanceNotice(null);
    form.clearErrors("mode");
    form.setValue("mode", mode, { shouldValidate: true });
  };

  const onCustomChange = (raw: string) => {
    form.setValue("customAmount", raw, { shouldValidate: true });
    const error = validateSettleAmount({ mode: "custom", custom: raw, balance });
    if (watchedMode === "custom") {
      if (error && raw.trim() !== "") {
        form.setError("customAmount", { message: error.message });
      } else if (!error) {
        form.clearErrors("customAmount");
      }
    }
  };

  const submit = async (values: SettleDebtFormValues) => {
    const amountError = validateSettleAmount({
      mode: values.mode ?? null,
      custom: values.customAmount,
      balance,
    });
    if (amountError) {
      if (amountError.key === "no_mode") {
        form.setError("mode", { message: amountError.message });
      } else {
        form.setError("customAmount", { message: amountError.message });
      }
      return;
    }
    if (!isSettleMethod(values.method)) {
      form.setError("method", { message: "روش دریافت را انتخاب کنید" });
      return;
    }
    const settledAmount = settleAmountFor({
      mode: values.mode ?? null,
      custom: values.customAmount,
      balance,
    });
    if (settledAmount === null) return;
    const method: SettleDebtMethod = values.method;

    // Re-read before writing: if the balance moved under the open modal,
    // say so and reset the selection — never submit against stale numbers.
    // The one exception is an identical retry after an unknown outcome: the
    // movement may be our own previous attempt landing, and replaying the
    // same key + payload is exactly how it is reconciled.
    const isReplayRetry =
      submitUnknown &&
      lastAttemptRef.current !== null &&
      lastAttemptRef.current.amount === settledAmount &&
      lastAttemptRef.current.method === method;
    try {
      const payload = await dispatch(getDebtDetail(values.orderId)).unwrap();
      const fresh = (payload as { data?: CustomerDebtDetailType })?.data;
      if (fresh) {
        setDetail(fresh);
        if (fresh.debt.balance !== balance && !isReplayRetry) {
          setBalanceNotice(fresh.debt.balance);
          form.setValue("mode", undefined, { shouldValidate: true });
          form.setValue("customAmount", "", { shouldValidate: true });
          form.clearErrors("customAmount");
          form.clearErrors("mode");
          // The selection was made against stale numbers: rotate the key too.
          clearIdempotency();
          return;
        }
      }
    } catch (err) {
      notifyError(err, "دریافت دوباره مانده بدهی انجام نشد");
      return;
    }

    const key = resolveIdempotencyKey({ amount: settledAmount, method });
    lastAttemptRef.current = { key, amount: settledAmount, method };
    try {
      const res = await dispatch(
        settleDebt({
          orderId: values.orderId,
          amount: settledAmount,
          method,
          idempotencyKey: key,
        }),
      ).unwrap();
      const recorded = (res as { data?: SettleDebtResultType })?.data;
      const newBalance = recorded?.balance ?? balanceAfter(settledAmount, balance);
      notifySuccess(`وصول ثبت شد — مانده: ${formatPrice(newBalance)}`);
      clearIdempotency();
      setSubmitUnknown(false);
      onSettled();
      onClose();
    } catch (err) {
      if (isUnknownSettleOutcome(err)) {
        // The collection may already be recorded; keep key + attempt so an
        // identical retry replays it instead of collecting twice. A changed
        // amount/method rotates via `shouldRotateKey` on the next submit.
        setSubmitUnknown(true);
      } else {
        // Definite rejection (the server answered): nothing was recorded
        // under this key, so the next submit mints a fresh one.
        clearIdempotency();
        setSubmitUnknown(false);
        notifyError(err, "ثبت وصول انجام نشد");
      }
    }
  };

  const name = detail?.order.customerName || customerName || "—";
  const phone = detail?.debt.customerPhone || customerPhone || "";
  const number = detail?.order.orderNumber || orderNumber || "";
  const errors = form.formState.errors;

  const submitLabel = busy
    ? "لطفا صبر کنید..."
    : submitUnknown
      ? "تلاش مجدد"
      : amount !== null
        ? `ثبت وصول ${formatPrice(amount)}`
        : "ثبت وصول";

  return (
    <Modal
      isOpen={open}
      onClose={handleClose}
      title="ثبت وصول بدهی"
      maxWidth="max-w-md"
      mobileSheet
    >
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

        {balanceNotice !== null && (
          <p
            role="alert"
            className="rounded-xl border border-amber-200 dark:border-amber-500/30 bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300 px-3 py-2 text-sm"
          >
            مانده تغییر کرده است: {formatPrice(balanceNotice)} — مبلغ را دوباره
            انتخاب کنید.
          </p>
        )}

        {submitUnknown && (
          <p
            role="alert"
            className="rounded-xl border border-red-200 dark:border-red-500/30 bg-red-50 dark:bg-red-500/10 text-red-700 dark:text-red-300 px-3 py-2 text-sm"
          >
            نتیجهٔ ثبت هنوز مشخص نیست؛ با همان تلاش دوباره بررسی می‌شود.
          </p>
        )}

        <div className="flex flex-col space-y-1">
          <span className="text-sm font-medium text-stone-700 dark:text-stone-300">
            مبلغ وصول
          </span>
          <div
            className="grid grid-cols-2 gap-2"
            role="radiogroup"
            aria-label="انتخاب مبلغ وصول"
          >
            <button
              type="button"
              role="radio"
              aria-checked={watchedMode === "full"}
              onClick={() => pickMode("full")}
              className={cn(
                "min-h-11 px-3 py-2 rounded-xl text-sm text-start transition motion-reduce:transition-none cursor-pointer active:scale-[0.98] motion-reduce:active:scale-100",
                watchedMode === "full"
                  ? "bg-ember-500 text-white"
                  : "border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-stone-700 dark:text-stone-200 hover:border-ember-500",
              )}
            >
              <span className="block font-medium">کل مانده</span>
              <span
                className={cn(
                  "block text-xs mt-0.5",
                  watchedMode === "full"
                    ? "text-white/85"
                    : "text-stone-500 dark:text-stone-400",
                )}
              >
                {formatPrice(balance)}
              </span>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={watchedMode === "custom"}
              onClick={() => pickMode("custom")}
              className={cn(
                "min-h-11 px-3 py-2 rounded-xl text-sm text-start transition motion-reduce:transition-none cursor-pointer active:scale-[0.98] motion-reduce:active:scale-100",
                watchedMode === "custom"
                  ? "bg-ember-500 text-white"
                  : "border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-stone-700 dark:text-stone-200 hover:border-ember-500",
              )}
            >
              <span className="block font-medium">مبلغ دلخواه</span>
              <span
                className={cn(
                  "block text-xs mt-0.5",
                  watchedMode === "custom"
                    ? "text-white/85"
                    : "text-stone-500 dark:text-stone-400",
                )}
              >
                حداکثر {formatPrice(balance)}
              </span>
            </button>
          </div>
          {errors.mode ? (
            <p className="text-red-600 dark:text-red-400 text-sm">
              {errors.mode.message}
            </p>
          ) : null}
        </div>

        <div className="flex flex-col space-y-1">
          <label
            htmlFor="settle-amount"
            className="text-sm font-medium text-stone-700 dark:text-stone-300"
          >
            مبلغ وصول (تومان)
          </label>
          <input
            id="settle-amount"
            type="text"
            inputMode="numeric"
            dir="ltr"
            aria-required="true"
            disabled={watchedMode !== "custom"}
            value={watchedCustom ? formatGroupedInput(watchedCustom) : ""}
            onChange={(e) => onCustomChange(e.target.value)}
            placeholder={
              watchedMode === "custom" ? "مبلغ دلخواه را وارد کنید" : undefined
            }
            className="w-full py-2 px-3 rounded-xl border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none transition motion-reduce:transition-none text-sm text-stone-800 dark:text-stone-100 disabled:opacity-50 disabled:cursor-not-allowed"
          />
          {errors.customAmount ? (
            <p className="text-red-600 dark:text-red-400 text-sm">
              {errors.customAmount.message}
            </p>
          ) : watchedMode === "full" ? (
            <p className="text-xs text-stone-500 dark:text-stone-400">
              کل مانده وصول می‌شود: {formatPrice(balance)}
            </p>
          ) : watchedMode === "custom" && amount !== null ? (
            <p className="text-xs text-stone-500 dark:text-stone-400">
              حداکثر {formatPrice(balance)}
            </p>
          ) : null}
        </div>

        <div className="flex flex-col space-y-1">
          <label
            htmlFor="settle-method"
            className="text-sm font-medium text-stone-700 dark:text-stone-300"
          >
            روش دریافت
          </label>
          <div className="relative">
            <select
              id="settle-method"
              aria-required="true"
              value={watchedMethod ?? ""}
              onChange={(e) => {
                const value = e.target.value;
                form.setValue(
                  "method",
                  value === "cash" || value === "card" ? value : undefined,
                  { shouldValidate: true },
                );
                if (value) form.clearErrors("method");
              }}
              className="w-full appearance-none cursor-pointer py-2 px-3 pe-8 rounded-xl border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none transition motion-reduce:transition-none text-sm text-stone-800 dark:text-stone-100"
            >
              <option value="">روش دریافت را انتخاب کنید</option>
              <option value="cash">نقدی</option>
              <option value="card">کارت</option>
            </select>
            <ChevronDown
              size={16}
              aria-hidden="true"
              className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-stone-400 dark:text-stone-500"
            />
          </div>
          {errors.method ? (
            <p className="text-red-600 dark:text-red-400 text-sm">
              {errors.method.message}
            </p>
          ) : null}
        </div>

        {amount !== null && (
          <p className="rounded-xl border border-stone-200 dark:border-white/10 bg-stone-50 dark:bg-white/5 px-3 py-2 text-sm text-stone-700 dark:text-stone-200">
            مبلغ وصول:{" "}
            <span className="font-bold text-stone-900 dark:text-stone-100">
              {formatPrice(amount)}
            </span>
            {" — "}
            مانده پس از ثبت:{" "}
            <span className="font-bold text-stone-900 dark:text-stone-100">
              {formatPrice(balanceAfter(amount, balance))}
            </span>
          </p>
        )}

        <section
          aria-label="تاریخچهٔ وصول‌های این بدهی"
          className="rounded-xl border border-stone-200 dark:border-white/10 bg-ember-50 dark:bg-white/5 p-3 space-y-2"
        >
          <p className="text-sm font-medium text-stone-700 dark:text-stone-300">
            تاریخچهٔ وصول‌های این بدهی
          </p>
          {payments.length > 0 ? (
            <ul className="max-h-36 overflow-y-auto space-y-2 text-sm">
              {payments.map((payment) => (
                <li
                  key={payment.id}
                  className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 px-3 py-2"
                >
                  <span className="font-bold text-stone-900 dark:text-stone-100">
                    {formatPrice(payment.amount)}
                    <span className="ms-2 text-xs font-normal text-stone-500 dark:text-stone-400">
                      {methodLabel(payment.method)}
                    </span>
                  </span>
                  <span className="text-xs text-stone-500 dark:text-stone-400">
                    {formatFaDateTime(payment.createdAt, { monthName: true })}
                  </span>
                  <span className="text-xs text-stone-500 dark:text-stone-400">
                    مانده پس از آن: {formatPrice(payment.balanceAfter)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-stone-500 dark:text-stone-400">
              هنوز وصلی ثبت نشده است
            </p>
          )}
        </section>

        {detail && detail.history.length > 0 && (
          <div className="space-y-2">
            <p className="text-sm font-medium text-stone-700 dark:text-stone-300">
              تاریخچهٔ وضعیت سفارش
            </p>
            <ul className="max-h-32 overflow-y-auto space-y-1 text-xs text-stone-500 dark:text-stone-400">
              {detail.history.map((h, i) => (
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
            onClick={handleClose}
            className="min-h-9 px-4 py-2 text-sm rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-stone-700 dark:text-stone-200 hover:border-ember-500 transition motion-reduce:transition-none cursor-pointer"
          >
            انصراف
          </button>
          <Button type="submit" size="sm" disabled={busy}>
            {submitLabel}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
