"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ClipboardList,
  CheckCircle2,
  CreditCard,
  Loader2,
  RotateCcw,
} from "lucide-react";
import Modal from "@/components/Modal";
import ConfirmDialog from "@/components/ConfirmDialog";
import { Button } from "@/components/Button";
import { Badge } from "@/components/Badge";
import { orderStatusToTone } from "@/features/order/board";
import { formatNumber, formatPrice } from "@/libs/price";
import { getApiMessage } from "@/libs/api-errors";
import { notifyError, notifySuccess } from "@/libs/toast";
import {
  formatFaDateTime,
  orderStatusLabel,
  orderTypeLabel,
  STATUS_ACTION_LABEL,
} from "@/features/order/constants";
import {
  completionSteps,
  ownerAdvanceLabel,
  ownerCanCancel,
  ownerFlowSteps,
} from "@/features/order/flow";
import { newIdempotencyKey } from "@/features/order/offline-queue";
import {
  changeOrderStatus,
  getOrder,
  refundOrder,
  registerTender,
  type ChangeOrderStatusBody,
} from "@/store/order/action";
import { clearCurrent } from "@/store/order/orderSlice";
import { detailForId } from "@/store/order/detail-state";
import { refundAmountError } from "@/store/order/refund-state";
import {
  MANUAL_TENDER_METHODS,
  RECEIPT_LABELS_FA,
  RECEIPT_TONE_CLASS,
  TENDER_ERROR_MESSAGES,
  TENDER_METHOD_FA,
  classifyTenderError,
  isTenderMethod,
  orderErrorInput,
  receiptLines,
  resolveFullTenderMethod,
  stableSubmitKey,
  type ManualTenderMethod,
  type SubmitKey,
} from "@/features/order/payment";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { canUseCapability } from "@/features/employee/capabilities";
import {
  canTenderCredit,
  creditDebtView,
  FINANCIAL_STATUS_FA,
  financialStatusOf,
} from "@/features/order/pos-review";

/** POS/detail tender labels (local: credit reads «نسیه», never «اعتباری»). */
const TENDER_LABELS_LOCAL: Record<string, string> = {
  cash: "نقدی",
  card: "کارت",
  credit: "نسیه",
};

interface OrderDetailModalProps {
  orderId: string | null;
  onClose: () => void;
  onChanged: () => void;
}

/**
 * One replay key per refund attempt. `crypto.randomUUID` only exists in a
 * secure context and the app is served over plain HTTP by default, so the
 * fallback keeps the dialog usable there — the key only has to be unique,
 * not cryptographically strong.
 */
function newRefundKey(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return `refund-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function OrderDetailModal({
  orderId,
  onClose,
  onChanged,
}: OrderDetailModalProps) {
  const dispatch = useAppDispatch();
  const current = useAppSelector((s) => s.order.current);
  // The detail owns its loading/error flags: the board's shared `pending`
  // flips on other order requests and must not drive this modal (#34).
  const detailPending = useAppSelector((s) => s.order.detailPending);
  const detailError = useAppSelector((s) => s.order.detailError);
  const detailErrorId = useAppSelector((s) => s.order.detailErrorId);
  const user = useAppSelector((s) => s.user.user);
  const canWriteOrders = canUseCapability(user, "orders:write");
  // Local, per-request busy marker. The slice-wide `s.order.pending` also flips
  // on the board's 20s poll, which would grey these buttons mid-interaction.
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  // Cancel and refund are the two transitions that need a confirmation step.
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  // Prep estimate in minutes (#122), carried on the next status change.
  const [etaInput, setEtaInput] = useState("");
  // Refund (#198). The dialog owns its draft, its replay key and its failure:
  // a rejected attempt stays open with the server message and the same key, so
  // the retry replays that attempt instead of starting a second refund.
  const [confirmRefund, setConfirmRefund] = useState(false);
  const [refundAmount, setRefundAmount] = useState("");
  const [refundReason, setRefundReason] = useState("");
  const [refundKey, setRefundKey] = useState<string | null>(null);
  const [refundPending, setRefundPending] = useState(false);
  const [refundError, setRefundError] = useState<string | null>(null);
  // One-click full payment (#312): the chosen manual method, its busy flag,
  // its inline failure and its one replay key. The method is seeded from the
  // order's own `paymentMethod` once per order (below), never overwritten
  // while the user is picking chips.
  const [payMethod, setPayMethod] = useState<ManualTenderMethod>("cash");
  const [payBusy, setPayBusy] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  const [payUncertain, setPayUncertain] = useState(false);
  const paySubmitKeyRef = useRef<SubmitKey | null>(null);
  const payMethodInitForRef = useRef<string | null>(null);

  useEffect(() => {
    // Reset local per-order state on every open/switch; a confirm dialog or a
    // busy status button from the previous order must not carry over.
    setPendingAction(null);
    setConfirmCancel(false);
    setCancelReason("");
    setEtaInput("");
    setConfirmRefund(false);
    setRefundAmount("");
    setRefundReason("");
    setRefundKey(null);
    setRefundPending(false);
    setRefundError(null);
    setPayBusy(false);
    setPayError(null);
    setPayUncertain(false);
    paySubmitKeyRef.current = null;

    if (orderId) {
      dispatch(getOrder(orderId));
    } else {
      dispatch(clearCurrent());
    }
  }, [dispatch, orderId]);

  // The id guard covers the render before the pending action lands, so a
  // previously opened order is never shown for the new one.
  const detail = detailForId(current, orderId);
  // Only the failure for the order actually open may be shown: switching to a
  // different id must never inherit the previous order's error message.
  const detailFailed = !!detailError && detailErrorId === orderId;
  const retry = () => {
    if (orderId) dispatch(getOrder(orderId));
  };
  const registers = useAppSelector((s) => s.cashRegister.items);
  const registerName = detail?.cashRegisterId
    ? registers.find((r) => r._id === detail.cashRegisterId)?.name
    : undefined;
  const paymentLabel = detail?.paymentMethod
    ? (TENDER_LABELS_LOCAL[detail.paymentMethod] ?? detail.paymentMethod)
    : undefined;

  useEffect(() => {
    setEtaInput(detail?.etaMinutes != null ? String(detail.etaMinutes) : "");
  }, [orderId, detail?.etaMinutes]);

  // Seed the one-click method from the order's stored `paymentMethod` once
  // per loaded order. The ref guard (cleared whenever no detail is loaded)
  // keeps a refresh from overwriting the user's chip picks.
  useEffect(() => {
    if (!detail?.id) {
      payMethodInitForRef.current = null;
      return;
    }
    if (payMethodInitForRef.current === detail.id) return;
    payMethodInitForRef.current = detail.id;
    setPayMethod(resolveFullTenderMethod(detail.paymentMethod));
  }, [detail]);

  /** Drop the refund draft, its replay key and its failure. */
  const resetRefund = () => {
    setConfirmRefund(false);
    setRefundAmount("");
    setRefundReason("");
    setRefundKey(null);
    setRefundPending(false);
    setRefundError(null);
  };

  const close = () => {
    setPendingAction(null);
    setConfirmCancel(false);
    setCancelReason("");
    setEtaInput("");
    setPayUncertain(false);
    resetRefund();
    onClose();
  };

  /** Valid estimate to send, `undefined` when the field is empty. */
  const etaToSend = (() => {
    const trimmed = etaInput.trim();
    if (!trimmed) return undefined;
    const parsed = Number(trimmed);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 480) {
      return undefined;
    }
    return parsed;
  })();
  const etaInvalid = etaInput.trim() !== "" && etaToSend === undefined;

  const run = (to: string, note?: string) => {
    if (!detail) return;
    setPendingAction(to);
    dispatch(changeOrderStatus({ orderId: detail.id, to, note, etaMinutes: etaToSend }))
      .unwrap()
      .then((res) => {
        notifySuccess(
          (res as { message?: string })?.message,
          "وضعیت سفارش به‌روزرسانی شد"
        );
        onChanged();
      })
      .catch((err) => {
        notifyError(err, "تغییر وضعیت انجام نشد");
      })
      .finally(() => {
        setPendingAction(null);
        // The cancel confirm stays open while the request runs (so its
        // pending state is visible); every other transition has no dialog.
        if (to === "cancelled") {
          setConfirmCancel(false);
          setCancelReason("");
        }
      });
  };

  /**
   * One primary action for the simplified owner flow: dispatch the server-valid
   * chain step by step (each call is a real transition the server re-validates),
   * carrying the prep estimate on the first step only. If a later step fails
   * after earlier ones landed, show the error and reload the detail + board so
   * the partially advanced state is shown honestly instead of claiming the
   * final status.
   */
  const advance = async () => {
    if (!detail || pendingAction !== null || etaInvalid) return;
    const orderId = detail.id;
    const steps = ownerFlowSteps(detail.status);
    if (steps.length === 0) return;
    setPendingAction(steps[0]);
    let completedSteps = 0;
    let lastResponse: unknown;
    try {
      for (let index = 0; index < steps.length; index += 1) {
        const body: ChangeOrderStatusBody = {
          orderId,
          to: steps[index],
          ...(index === 0 && etaToSend !== undefined
            ? { etaMinutes: etaToSend }
            : {}),
        };
        try {
          lastResponse = await dispatch(changeOrderStatus(body)).unwrap();
        } catch (err) {
          notifyError(err, "تغییر وضعیت انجام نشد");
          if (completedSteps > 0) {
            dispatch(getOrder(orderId));
            onChanged();
          }
          return;
        }
        completedSteps += 1;
      }
      notifySuccess(
        (lastResponse as { message?: string })?.message,
        "وضعیت سفارش به‌روزرسانی شد"
      );
      onChanged();
    } finally {
      setPendingAction(null);
    }
  };

  /**
   * One-click full payment from the detail: one tender for the whole
   * remaining balance with the picked method, optionally followed by the
   * full completion chain. A tender failure is shown inline and never
   * proceeds to status steps; a status failure after the money landed says
   * so honestly and reloads the detail instead of claiming success.
   */
  const payFull = async (complete: boolean) => {
    if (payUncertain) return;
    if (!detail || payBusy || pendingAction !== null) return;
    if (!canWriteOrders || detail.status === "cancelled") return;
    const targetId = detail.id;
    const remaining =
      typeof detail.remaining === "number" && detail.remaining > 0
        ? detail.remaining
        : 0;
    setPayBusy(true);
    setPayError(null);
    let tenderLanded = false;
    try {
      if (remaining > 0) {
        const fingerprint = `${targetId}|${payMethod}|${remaining}`;
        const nextKey = stableSubmitKey(
          paySubmitKeyRef.current,
          fingerprint,
          newIdempotencyKey
        );
        paySubmitKeyRef.current = nextKey;
        try {
          await dispatch(
            registerTender({
              orderId: targetId,
              method: payMethod,
              amount: remaining,
              idempotencyKey: nextKey.key,
            })
          ).unwrap();
          paySubmitKeyRef.current = null;
          tenderLanded = true;
        } catch (err) {
          const kind = classifyTenderError(orderErrorInput(err));
          const message = TENDER_ERROR_MESSAGES[kind];
          setPayError(message);
          if (kind === "transient") setPayUncertain(true);
          notifyError(err, message);
          return;
        }
      }

      if (complete) {
        let completionFailed = false;
        let completionError: unknown = null;
        try {
          const res = await dispatch(getOrder(targetId)).unwrap();
          const freshStatus =
            (res as { data?: { status?: string } })?.data?.status ??
            detail.status;
          const steps = completionSteps(freshStatus);
          if (steps.length === 0 && freshStatus !== "completed") {
            completionFailed = true;
          } else {
            for (const step of steps) {
              await dispatch(
                changeOrderStatus({ orderId: targetId, to: step })
              ).unwrap();
            }
          }
        } catch (err) {
          completionFailed = true;
          completionError = err;
        }
        if (completionFailed) {
          const message = tenderLanded
            ? "پرداخت ثبت شد اما تکمیل سفارش انجام نشد؛ دوباره تلاش کنید"
            : "تغییر وضعیت انجام نشد";
          setPayError(message);
          notifyError(completionError, message);
          dispatch(getOrder(targetId));
          onChanged();
          return;
        }
      }

      notifySuccess(
        complete ? "پرداخت و تکمیل سفارش انجام شد" : "پرداخت کامل ثبت شد"
      );
      dispatch(getOrder(targetId));
      onChanged();
    } finally {
      setPayBusy(false);
    }
  };

  /**
   * A transient tender failure may still have landed server-side: re-read
   * the order before any retry, so the cashier never pays twice. Success
   * (whatever it reports) clears the uncertain state; failure keeps it.
   */
  const checkPayStatus = async () => {
    if (!detail || payBusy) return;
    setPayBusy(true);
    try {
      await dispatch(getOrder(detail.id)).unwrap();
      setPayUncertain(false);
      setPayError(null);
    } catch (err) {
      notifyError(err, "بررسی وضعیت انجام نشد");
    } finally {
      setPayBusy(false);
    }
  };

  const confirmCancellation = () => {
    run("cancelled", cancelReason.trim());
  };

  const openRefund = () => {
    if (!detail) return;
    setRefundAmount("");
    setRefundReason("");
    setRefundError(null);
    // One key per attempt: every retry inside this dialog reuses it.
    setRefundKey(newRefundKey());
    setConfirmRefund(true);
  };

  const amountError = refundAmountError(refundAmount, detail?.refundable ?? 0);

  const confirmRefundAction = () => {
    if (!detail || refundPending) return;
    const error = refundAmountError(refundAmount, detail.refundable ?? 0);
    if (error) {
      setRefundError(error);
      return;
    }
    // A retry after a failure must replay the same attempt; a new key here
    // could write a second refund if the first request did reach the server.
    const key = refundKey ?? newRefundKey();
    if (!refundKey) setRefundKey(key);
    setRefundError(null);
    setRefundPending(true);
    dispatch(
      refundOrder({
        orderId: detail.id,
        amount: Number(refundAmount.trim()),
        reason: refundReason.trim() || undefined,
        idempotencyKey: key,
      })
    )
      .unwrap()
      .then(() => {
        // The thunk already re-read the detail; the ledger row itself is never
        // written over `current`.
        resetRefund();
      })
      .catch((err) => {
        // Stay open with the key and the server's message so the user can fix
        // the input or retry the same attempt.
        setRefundError(getApiMessage(err, "ثبت بازپرداخت انجام نشد"));
      })
      .finally(() => {
        setRefundPending(false);
      });
  };

  const advanceSteps = detail ? ownerFlowSteps(detail.status) : [];
  const advanceLabel = detail ? ownerAdvanceLabel(detail.status) : null;
  const canCancel = detail ? ownerCanCancel(detail.status) : false;
  const busy = pendingAction !== null || etaInvalid;
  const payRemaining =
    detail && typeof detail.remaining === "number" && detail.remaining > 0
      ? detail.remaining
      : 0;
  const payCompletionSteps = detail ? completionSteps(detail.status) : [];
  const showPaymentActions =
    !!detail &&
    canWriteOrders &&
    detail.status !== "cancelled" &&
    (payRemaining > 0 ||
      (payCompletionSteps.length > 0 && detail.status !== "completed"));
  const financialStatus = detail ? financialStatusOf(detail) : "unknown";
  const debtView = detail
    ? creditDebtView({
        paymentMethod: detail.paymentMethod,
        total: detail.total,
        tenders: detail.tenders,
        debt: detail.debt,
      })
    : null;
  const canCreditTender = detail ? canTenderCredit(detail) : false;
  const detailReceiptLines = detail
    ? receiptLines({
        subtotal: detail.subtotal,
        discount: detail.discount,
        serviceCharge: detail.serviceCharge,
        tax: detail.tax,
        tip: detail.tip,
        total: detail.total,
        paidAmount: detail.paidAmount,
        remaining: detail.remaining,
        isPaid: detail.isPaid,
      })
    : [];

  return (
    <>
      <Modal
        isOpen={!!orderId}
        onClose={close}
        title={
          detail
            ? `سفارش ${detail.orderNumber}`
            : "جزئیات سفارش"
        }
        maxWidth="max-w-2xl"
        mobileFullPage
      >
        {detailFailed && !detailPending && !detail ? (
          <div className="space-y-4">
            <p className="flex items-center gap-2 text-sm text-red-600 dark:text-red-400">
              <AlertCircle size={16} className="shrink-0" />
              جزئیات سفارش بارگذاری نشد. دوباره تلاش کنید.
            </p>
            <Button variant="outline" size="sm" onClick={retry}>
              تلاش مجدد
            </Button>
          </div>
        ) : !detail ? (
          <p className="flex items-center gap-2 text-sm text-stone-500 dark:text-stone-400">
            <Loader2
              size={16}
              className="animate-spin text-ember-600 dark:text-ember-200"
            />
            در حال دریافت جزئیات...
          </p>
        ) : (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center gap-3">
              <Badge tone={orderStatusToTone(detail.status)}>
                {orderStatusLabel(detail.status)}
              </Badge>
              <Badge tone="neutral">{orderTypeLabel(detail.type)}</Badge>
              {detail.discountCode && (
                <Badge tone="success">
                  <span dir="ltr">{detail.discountCode}</span>
                </Badge>
              )}
              {detail.table && (
                <span className="text-xs text-stone-500 dark:text-stone-400">
                  میز: {detail.table}
                </span>
              )}
              <span className="text-xs text-stone-500 dark:text-stone-400 ms-auto">
                {formatFaDateTime(detail.createdAt)}
              </span>
            </div>

            <div className="rounded-xl border border-stone-200 dark:border-white/10 p-3 space-y-1 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="text-stone-500 dark:text-stone-400">مبلغ کل</span>
                <span className="font-semibold text-stone-900 dark:text-stone-100">
                  {formatPrice(detail.total)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-stone-500 dark:text-stone-400">
                  پرداخت ثبت‌شده
                </span>
                <span className="text-stone-900 dark:text-stone-100">
                  {typeof detail.paidAmount === "number"
                    ? formatPrice(detail.paidAmount)
                    : "نامشخص"}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-stone-500 dark:text-stone-400">
                  ماندهٔ سفارش
                </span>
                <span className="text-stone-900 dark:text-stone-100">
                  {typeof detail.remaining === "number"
                    ? formatPrice(detail.remaining)
                    : "نامشخص"}
                </span>
              </div>
              <p className="font-semibold text-stone-900 dark:text-stone-100">
                {FINANCIAL_STATUS_FA[financialStatus]}
              </p>
              {debtView?.hasCredit && debtView.outstanding != null ? (
                <p className="text-stone-700 dark:text-stone-200">
                  بدهی مشتری: {formatPrice(debtView.outstanding)}
                </p>
              ) : debtView && debtView.creditRecorded > 0 ? (
                <p className="text-stone-700 dark:text-stone-200">
                  مبلغ ثبت‌شده به‌عنوان نسیه:{" "}
                  {formatPrice(debtView.creditRecorded)}
                </p>
              ) : null}
            </div>

            {showPaymentActions && (
              <div className="space-y-3">
                <h4 className="text-sm font-semibold text-stone-900 dark:text-stone-100 flex flex-wrap items-center gap-2">
                  <CreditCard
                    size={16}
                    className="text-ember-600 dark:text-ember-200"
                  />
                  پرداخت سفارش
                </h4>
                {payUncertain && (
                  <div
                    role="alert"
                    className="rounded-xl border border-amber-300/60 bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300 p-3 space-y-2 text-sm"
                  >
                    <p>
                      نتیجهٔ ثبت پرداخت مشخص نیست؛ ممکن است پرداخت ثبت شده
                      باشد. ابتدا وضعیت را بررسی کنید و دوباره وجه دریافت
                      نکنید.
                    </p>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => void checkPayStatus()}
                      disabled={payBusy}
                    >
                      بررسی وضعیت پرداخت
                    </Button>
                  </div>
                )}
                {payRemaining > 0 && (
                  <>
                    <div
                      role="radiogroup"
                      aria-label="روش پرداخت"
                      className="flex flex-wrap gap-2"
                    >
                      {MANUAL_TENDER_METHODS.map((method) => (
                        <button
                          key={method}
                          type="button"
                          role="radio"
                          aria-checked={payMethod === method}
                          onClick={() => setPayMethod(method)}
                          disabled={
                            payBusy ||
                            payUncertain ||
                            (method === "credit" && !canCreditTender)
                          }
                          className={`px-4 py-2 text-sm rounded-xl border transition motion-reduce:transition-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                            payMethod === method
                              ? "border-ember-500 bg-ember-500/10 dark:bg-ember-500/20 text-ember-700 dark:text-ember-200 font-medium"
                              : "border-stone-200 dark:border-white/10 text-stone-600 dark:text-stone-300 hover:border-ember-500"
                          }`}
                        >
                          {TENDER_LABELS_LOCAL[method]}
                        </button>
                      ))}
                    </div>
                    {payMethod === "card" && (
                      <p className="text-xs text-stone-500 dark:text-stone-400">
                        پس از تأیید دریافت وجه روی کارت‌خوان، ثبت کنید.
                      </p>
                    )}
                    {payMethod === "credit" && (
                      <p className="text-xs text-stone-500 dark:text-stone-400">
                        این مبلغ به بدهی مشتری اضافه می‌شود؛ وجه دریافتی
                        نیست.
                      </p>
                    )}
                    {!canCreditTender && payMethod !== "credit" && (
                      <p className="text-xs text-stone-500 dark:text-stone-400">
                        نسیه فقط برای سفارشی ممکن است که هنگام ثبت، «نسیه»
                        انتخاب شده باشد.
                      </p>
                    )}
                  </>
                )}
                <div className="flex flex-wrap gap-2">
                  {payRemaining > 0 ? (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        className="min-h-9"
                        disabled={payBusy || payUncertain}
                        onClick={() => void payFull(false)}
                      >
                        {payBusy
                          ? "در حال ثبت…"
                          : `ثبت پرداخت ${formatPrice(payRemaining)}`}
                      </Button>
                      {payCompletionSteps.length > 0 && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="min-h-9"
                          disabled={payBusy || payUncertain}
                          onClick={() => void payFull(true)}
                        >
                          {payBusy ? "در حال ثبت…" : "ثبت پرداخت و تکمیل سفارش"}
                        </Button>
                      )}
                    </>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="min-h-9"
                      disabled={payBusy || payUncertain}
                      onClick={() => void payFull(true)}
                    >
                      {payBusy ? "در حال ثبت…" : "تکمیل سفارش"}
                    </Button>
                  )}
                </div>
                {payRemaining > 0 && payCompletionSteps.length > 0 && (
                  <p className="text-xs text-stone-500 dark:text-stone-400">
                    پرداخت ثبت می‌شود و وضعیت سفارش تا تکمیل پیش می‌رود. اگر
                    تغییر وضعیت شکست بخورد، پرداخت ثبت‌شده سر جایش می‌ماند و
                    می‌توانید تکمیل را دوباره تلاش کنید.
                  </p>
                )}
                {payError && (
                  <p
                    role="alert"
                    className="text-sm text-red-600 dark:text-red-400"
                  >
                    {payError}
                  </p>
                )}
              </div>
            )}

            <div className="hidden sm:block rounded-xl border border-stone-200 dark:border-white/10 overflow-hidden">
              <table className="w-full text-sm text-right">
                <thead className="text-xs uppercase text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-white/10 bg-stone-50 dark:bg-white/5">
                  <tr>
                    <th className="px-4 py-3">آیتم (قیمت ثبت‌شده)</th>
                    <th className="px-4 py-3 text-center">تعداد</th>
                    <th className="px-4 py-3 text-center">جمع</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.items.map((item) => (
                    <tr
                      key={item.menuItemId}
                      className="border-t border-stone-100 dark:border-white/5"
                    >
                      <td className="px-4 py-3">
                        <span className="block text-stone-900 dark:text-stone-100">
                          {item.nameSnapshot}
                        </span>
                        <span className="block text-xs text-stone-500 dark:text-stone-400">
                          {formatPrice(item.unitPriceSnapshot)}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-center text-stone-600 dark:text-stone-300">
                        {formatNumber(item.qty)}
                      </td>
                      <td className="px-4 py-3 text-center font-semibold text-stone-900 dark:text-stone-100">
                        {formatPrice(item.lineTotal)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  {/*
                    #312: the same receipt breakdown as the POS, straight from
                    the detail payload. Zero-valued extras (no service charge,
                    no tip) are absent, never printed as «0».
                  */}
                  {detailReceiptLines.map((line) => (
                    <tr
                      key={line.key}
                      className={
                        line.tone === "total"
                          ? "border-t border-stone-200 dark:border-white/10"
                          : "border-t border-stone-100 dark:border-white/5"
                      }
                    >
                      <td
                        colSpan={2}
                        className={`px-4 py-2 text-start ${
                          line.tone === "total"
                            ? "font-semibold text-stone-900 dark:text-stone-100"
                            : "text-stone-600 dark:text-stone-300"
                        }`}
                      >
                        {RECEIPT_LABELS_FA[line.key]}
                        {line.key === "discount" && detail.discountCode && (
                          <span
                            dir="ltr"
                            className="ms-2 text-xs text-stone-500 dark:text-stone-400"
                          >
                            ({detail.discountCode})
                          </span>
                        )}
                      </td>
                      <td
                        className={`px-4 py-2 text-center ${RECEIPT_TONE_CLASS[line.tone]}`}
                      >
                        {formatPrice(line.amount)}
                      </td>
                    </tr>
                  ))}
                </tfoot>
              </table>
            </div>

            <div className="sm:hidden space-y-2 rounded-xl border border-stone-200 dark:border-white/10 p-3 divide-y divide-stone-200 dark:divide-white/10">
              {detail.items.map((item) => (
                <div
                  key={item.menuItemId}
                  className="flex items-start justify-between gap-2 py-2"
                >
                  <span className="min-w-0">
                    <span className="block text-sm text-stone-900 dark:text-stone-100">
                      {item.nameSnapshot}
                    </span>
                    <span className="block text-xs text-stone-500 dark:text-stone-400">
                      {formatPrice(item.unitPriceSnapshot)} ×{" "}
                      {formatNumber(item.qty)}
                    </span>
                  </span>
                  <span className="font-semibold text-stone-900 dark:text-stone-100">
                    {formatPrice(item.lineTotal)}
                  </span>
                </div>
              ))}
              {detailReceiptLines.map((line) => (
                <div
                  key={line.key}
                  className="flex items-center justify-between gap-2 py-1 text-sm"
                >
                  <span className="text-stone-600 dark:text-stone-300">
                    {RECEIPT_LABELS_FA[line.key]}
                    {line.key === "discount" && detail.discountCode && (
                      <span
                        dir="ltr"
                        className="ms-2 text-xs text-stone-500 dark:text-stone-400"
                      >
                        ({detail.discountCode})
                      </span>
                    )}
                  </span>
                  <span className={RECEIPT_TONE_CLASS[line.tone]}>
                    {formatPrice(line.amount)}
                  </span>
                </div>
              ))}
            </div>

            {/*
              #312: the tenders behind paidAmount, and the settled badge. The
              detail payload is the only place they exist.
            */}
            {((detail.tenders?.length ?? 0) > 0 || detail.isPaid) && (
              <div>
                <h4 className="text-sm font-semibold text-stone-900 dark:text-stone-100 mb-2 flex flex-wrap items-center gap-2">
                  <CreditCard
                    size={16}
                    className="text-ember-600 dark:text-ember-200"
                  />
                  پرداخت‌ها
                  {detail.isPaid && <Badge tone="success">تسویه‌شده</Badge>}
                </h4>
                {(detail.tenders ?? []).some(
                  (tender) => tender.method === "credit"
                ) && (
                  <p className="mb-2 text-xs text-stone-500 dark:text-stone-400">
                    مبالغ نسیه وجه دریافتی نیستند و به‌عنوان بدهی مشتری ثبت
                    شده‌اند.
                  </p>
                )}
                {(detail.tenders?.length ?? 0) > 0 && (
                  <ul className="space-y-1 text-sm">
                    {(detail.tenders ?? []).map((tender, index) => (
                      <li
                        key={tender.id || index}
                        className="flex items-center justify-between gap-2 text-stone-600 dark:text-stone-300"
                      >
                        <span>
                          {tender.method === "credit"
                            ? "نسیه"
                            : isTenderMethod(tender.method)
                              ? TENDER_METHOD_FA[tender.method]
                              : tender.method}
                          {tender.paidAt && (
                            <span className="ms-2 text-xs text-stone-500 dark:text-stone-400">
                              {formatFaDateTime(tender.paidAt)}
                            </span>
                          )}
                        </span>
                        <span className="font-semibold text-stone-900 dark:text-stone-100">
                          {formatPrice(tender.amount)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {detail.statusHistory.length > 0 && (
              <div>
                <h4 className="text-sm font-semibold text-stone-900 dark:text-stone-100 mb-2 flex items-center gap-2">
                  <ClipboardList size={16} className="text-ember-600 dark:text-ember-200" />
                  تاریخچه وضعیت
                </h4>
                <ol className="space-y-2">
                  {detail.statusHistory.map((entry, i) => (
                    <li
                      key={`${entry.to}-${i}`}
                      className="flex items-center gap-2 text-xs text-stone-500 dark:text-stone-400"
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-ember-500 shrink-0" />
                      {orderStatusLabel(entry.from)} ←{" "}
                      {orderStatusLabel(entry.to)}
                      <span className="ms-auto">{formatFaDateTime(entry.at)}</span>
                      {entry.note && (
                        <span className="text-stone-500 dark:text-stone-400">— {entry.note}</span>
                      )}
                    </li>
                  ))}
                </ol>
              </div>
            )}

            {detail.notes && (
              <p className="text-sm text-stone-600 dark:text-stone-300 bg-stone-100 dark:bg-white/5 rounded-xl p-3">
                یادداشت: {detail.notes}
              </p>
            )}

            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              {(detail.customerName?.trim() || detail.customerPhone) && (
                <div className="text-stone-600 dark:text-stone-300">
                  <dt className="inline">مشتری: </dt>
                  <dd className="inline">
                    {detail.customerName?.trim() && (
                      <span className="font-medium text-stone-900 dark:text-stone-100">
                        {detail.customerName.trim()}
                      </span>
                    )}{" "}
                    {detail.customerPhone && (
                      <span dir="ltr">{detail.customerPhone}</span>
                    )}
                  </dd>
                </div>
              )}
              {detail.source && (
                <div className="text-stone-600 dark:text-stone-300">
                  <dt className="inline">منبع: </dt>
                  <dd className="inline">
                    {detail.source === "qr"
                      ? "QR (منوی مشتریان)"
                      : detail.source === "owner"
                        ? "ثبت توسط رستوران"
                        : detail.source === "pos"
                          ? "صندوق"
                          : detail.source}
                  </dd>
                </div>
              )}
              {registerName && (
                <div className="text-stone-600 dark:text-stone-300">
                  <dt className="inline">صندوق: </dt>
                  <dd className="inline">{registerName}</dd>
                </div>
              )}
              {paymentLabel && (
                <div className="text-stone-600 dark:text-stone-300">
                  <dt className="inline">روش انتخاب‌شده هنگام ثبت: </dt>
                  <dd className="inline">{paymentLabel}</dd>
                </div>
              )}
              {detail.etaMinutes != null && (
                <div className="text-stone-600 dark:text-stone-300">
                  <dt className="inline">زمان تقریبی آماده‌سازی: </dt>
                  <dd className="inline">
                    {formatNumber(detail.etaMinutes)} دقیقه
                  </dd>
                </div>
              )}
            </dl>

            {detail.cancelReason && (
              <p className="text-sm text-red-600 dark:text-red-400">
                دلیل لغو: {detail.cancelReason}
              </p>
            )}

            {canWriteOrders &&
              (advanceSteps.length > 0 ||
                canCancel ||
                (detail.refundable ?? 0) > 0) && (
              <div className="space-y-3">
                {advanceLabel && advanceSteps.length > 0 && (
                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor="order-eta-minutes"
                      className="text-sm font-medium text-stone-700 dark:text-stone-300"
                    >
                      زمان تقریبی آماده‌سازی (دقیقه، اختیاری)
                    </label>
                    <input
                      id="order-eta-minutes"
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={480}
                      step={1}
                      dir="ltr"
                      value={etaInput}
                      onChange={(e) => setEtaInput(e.target.value)}
                      placeholder={
                        detail.etaMinutes != null
                          ? String(detail.etaMinutes)
                          : "مثلاً ۲۵"
                      }
                      className="w-full sm:w-48 py-2 px-3 rounded-lg border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none transition motion-reduce:transition-none text-sm text-stone-800 dark:text-stone-100"
                    />
                    {etaInvalid ? (
                      <p className="text-red-500 dark:text-red-400 text-sm">
                        عدد صحیح ۱ تا ۴۸۰ وارد کنید
                      </p>
                    ) : (
                      detail.etaMinutes != null && (
                        <p className="text-xs text-stone-500 dark:text-stone-400">
                          زمان فعلی: {formatNumber(detail.etaMinutes)} دقیقه
                        </p>
                      )
                    )}
                  </div>
                )}
                <div className="flex flex-wrap gap-2 justify-end">
                {(detail.refundable ?? 0) > 0 && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={pendingAction !== null}
                    onClick={openRefund}
                  >
                    <RotateCcw size={16} className="ms-1" />
                    بازپرداخت
                  </Button>
                )}
                {advanceLabel && advanceSteps.length > 0 && (
                  <Button
                    size="sm"
                    disabled={busy}
                    onClick={() => void advance()}
                  >
                    {detail.status === "pending" ? (
                      <CheckCircle2 size={16} className="ms-1" />
                    ) : (
                      <Loader2 size={16} className="ms-1" />
                    )}
                    {advanceLabel}
                  </Button>
                )}
                {canCancel && (
                  <Button
                    variant="destructive"
                    size="sm"
                    disabled={busy}
                    onClick={() => setConfirmCancel(true)}
                  >
                    {STATUS_ACTION_LABEL.cancelled}
                  </Button>
                )}
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>

      <ConfirmDialog
        isOpen={confirmCancel}
        title="لغو سفارش"
        description={
          <>
            <p>
              سفارش {detail?.orderNumber ?? ""} لغو شود؟ این عمل قابل بازگشت
              نیست.
            </p>
            <p className="mt-2 text-xs">
              با لغو سفارش، وضعیت آن به «لغو شده» تغییر می‌کند.
            </p>
            <label
              htmlFor="order-cancel-reason"
              className="block mt-3 text-sm font-medium text-stone-700 dark:text-stone-300"
            >
              دلیل لغو (اختیاری)
            </label>
            <textarea
              id="order-cancel-reason"
              rows={3}
              maxLength={500}
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="مثلاً مشتری در تماس گرفت و سفارش را لغو کرد"
              className="mt-1 w-full py-2 px-3 rounded-lg border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none transition motion-reduce:transition-none text-sm text-stone-800 dark:text-stone-100"
            />
            <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">
              حداکثر ۵۰۰ کاراکتر
            </p>
          </>
        }
        confirmText="بله، لغو کن"
        cancelText="انصراف"
        pending={pendingAction === "cancelled"}
        onConfirm={confirmCancellation}
        onCancel={() => {
          setConfirmCancel(false);
          setCancelReason("");
        }}
      />

      <ConfirmDialog
        isOpen={confirmRefund}
        title="بازپرداخت سفارش"
        description={
          <>
            <p>
              بازپرداخت برای سفارش {detail?.orderNumber ?? ""} ثبت شود؟ این عمل
              قابل بازگشت نیست.
            </p>
            <p className="mt-2 text-xs">
              ماندهٔ قابل بازپرداخت: {formatPrice(detail?.refundable ?? 0)}
            </p>
            {(detail?.refunded ?? 0) > 0 && (
              <p className="mt-1 text-xs">
                تاکنون بازپرداخت شده: {formatPrice(detail?.refunded ?? 0)}
              </p>
            )}
            <label
              htmlFor="order-refund-amount"
              className="block mt-3 text-sm font-medium text-stone-700 dark:text-stone-300"
            >
              مبلغ بازپرداخت (تومان)
            </label>
            <input
              id="order-refund-amount"
              type="number"
              inputMode="numeric"
              min={1}
              max={detail?.refundable ?? undefined}
              step={1}
              dir="ltr"
              aria-required="true"
              aria-invalid={
                refundAmount.trim() !== "" && amountError ? "true" : undefined
              }
              value={refundAmount}
              disabled={refundPending}
              onChange={(e) => {
                setRefundAmount(e.target.value);
                setRefundError(null);
              }}
              placeholder="مثلاً ۵۰۰۰۰"
              className="mt-1 w-full py-2 px-3 rounded-lg border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none transition motion-reduce:transition-none text-sm text-stone-800 dark:text-stone-100 disabled:opacity-60 disabled:cursor-not-allowed"
            />
            {refundAmount.trim() !== "" && amountError && (
              <p className="mt-1 text-xs text-red-500 dark:text-red-400">
                {amountError}
              </p>
            )}
            <label
              htmlFor="order-refund-reason"
              className="block mt-3 text-sm font-medium text-stone-700 dark:text-stone-300"
            >
              دلیل بازپرداخت (اختیاری)
            </label>
            <textarea
              id="order-refund-reason"
              rows={3}
              maxLength={500}
              value={refundReason}
              disabled={refundPending}
              onChange={(e) => setRefundReason(e.target.value)}
              placeholder="مثلاً اشتباه در مبلغ سفارش"
              className="mt-1 w-full py-2 px-3 rounded-lg border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none transition motion-reduce:transition-none text-sm text-stone-800 dark:text-stone-100 disabled:opacity-60 disabled:cursor-not-allowed"
            />
            <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">
              حداکثر ۵۰۰ کاراکتر
            </p>
            {refundError && (
              <p className="mt-2 flex items-start gap-1 text-sm text-red-600 dark:text-red-400">
                <AlertCircle size={14} className="mt-0.5 shrink-0" />
                {refundError}
              </p>
            )}
          </>
        }
        confirmText="بله، بازپرداخت کن"
        cancelText="انصراف"
        pending={refundPending}
        onConfirm={confirmRefundAction}
        onCancel={() => {
          // A request in flight owns the dialog: its pending state and the
          // server's answer have to stay visible until it settles.
          if (refundPending) return;
          resetRefund();
        }}
      />
    </>
  );
}
