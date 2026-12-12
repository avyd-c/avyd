"use client";

import { useEffect, useState } from "react";
import { AlertCircle, ClipboardList, CheckCircle2, Loader2 } from "lucide-react";
import Modal from "@/components/Modal";
import ConfirmDialog from "@/components/ConfirmDialog";
import { Button } from "@/components/Button";
import { Badge } from "@/components/Badge";
import { orderStatusToTone } from "@/features/order/board";
import { formatNumber, formatPrice } from "@/libs/price";
import { notifyError, notifySuccess } from "@/libs/toast";
import {
  formatFaDateTime,
  orderStatusLabel,
  orderTypeLabel,
  ownerAllowedNext,
  STATUS_ACTION_LABEL,
} from "@/features/order/constants";
import { changeOrderStatus, getOrder } from "@/store/order/action";
import { clearCurrent } from "@/store/order/orderSlice";
import { detailForId } from "@/store/order/detail-state";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

interface OrderDetailModalProps {
  orderId: string | null;
  onClose: () => void;
  onChanged: () => void;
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
  // Local, per-request busy marker. The slice-wide `s.order.pending` also flips
  // on the board's 20s poll, which would grey these buttons mid-interaction.
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  // Cancel is the only transition that needs a confirmation step.
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  // Prep estimate in minutes (#122), carried on the next status change.
  const [etaInput, setEtaInput] = useState("");

  useEffect(() => {
    // Reset local per-order state on every open/switch; a confirm dialog or a
    // busy status button from the previous order must not carry over.
    setPendingAction(null);
    setConfirmCancel(false);
    setCancelReason("");
    setEtaInput("");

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
  const paymentLabel =
    detail?.paymentMethod === "cash"
      ? "نقدی"
      : detail?.paymentMethod === "card"
        ? "کارت"
        : detail?.paymentMethod === "credit"
          ? "نسیه"
          : undefined;

  useEffect(() => {
    setEtaInput(detail?.etaMinutes != null ? String(detail.etaMinutes) : "");
  }, [orderId, detail?.etaMinutes]);

  const close = () => {
    setPendingAction(null);
    setConfirmCancel(false);
    setCancelReason("");
    setEtaInput("");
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

  const confirmCancellation = () => {
    run("cancelled", cancelReason.trim());
  };

  const next = detail ? ownerAllowedNext(detail.status) : [];
  const busy = pendingAction !== null || etaInvalid;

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

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <p className="text-stone-600 dark:text-stone-300">
                مشتری:{" "}
                <span className="font-medium text-stone-900 dark:text-stone-100">
                  {detail.customerName}
                </span>
              </p>
              <p className="text-stone-600 dark:text-stone-300" dir="ltr">
                {detail.customerPhone || "—"}
              </p>
              <p className="text-stone-600 dark:text-stone-300">
                منبع: {detail.source === "qr" ? "QR" : "ثبت توسط رستوران"}
              </p>
              <p className="text-stone-600 dark:text-stone-300">
                صندوق: {registerName || "—"}
              </p>
              <p className="text-stone-600 dark:text-stone-300">
                پرداخت: {paymentLabel || "—"}
              </p>
              <p className="text-stone-600 dark:text-stone-300">
                زبان: {detail.lang}
              </p>
            </div>

            {detail.notes && (
              <p className="text-sm text-stone-600 dark:text-stone-300 bg-stone-100 dark:bg-white/5 rounded-xl p-3">
                یادداشت: {detail.notes}
              </p>
            )}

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

            <div className="rounded-xl border border-stone-200 dark:border-white/10 overflow-hidden">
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
                  {detail.discount > 0 && (
                    <>
                      <tr className="border-t border-stone-100 dark:border-white/5">
                        <td colSpan={2} className="px-4 py-2 text-start text-stone-600 dark:text-stone-300">
                          جمع اقلام
                        </td>
                        <td className="px-4 py-2 text-center text-stone-600 dark:text-stone-300">
                          {formatPrice(detail.subtotal)}
                        </td>
                      </tr>
                      <tr className="border-t border-stone-100 dark:border-white/5">
                        <td colSpan={2} className="px-4 py-2 text-start text-stone-600 dark:text-stone-300">
                          تخفیف
                          {detail.discountCode && (
                            <span dir="ltr" className="ms-2 text-xs text-stone-500 dark:text-stone-400">
                              ({detail.discountCode})
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2 text-center font-semibold text-green-600 dark:text-green-400">
                          {formatPrice(detail.discount)}
                        </td>
                      </tr>
                    </>
                  )}
                  <tr className="border-t border-stone-200 dark:border-white/10">
                    <td colSpan={2} className="px-4 py-3 text-start font-semibold text-stone-900 dark:text-stone-100">
                      مبلغ کل
                    </td>
                    <td className="px-4 py-3 text-center font-bold text-stone-900 dark:text-stone-100">
                      {formatPrice(detail.total)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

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

            {detail.cancelReason && (
              <p className="text-sm text-red-600 dark:text-red-400">
                دلیل لغو: {detail.cancelReason}
              </p>
            )}

            {next.length > 0 && (
              <div className="flex flex-wrap gap-2 justify-end">
                {next.map((to) =>
                  to === "cancelled" ? (
                    <Button
                      key={to}
                      variant="destructive"
                      size="sm"
                      disabled={busy}
                      onClick={() => setConfirmCancel(true)}
                    >
                      {STATUS_ACTION_LABEL[to]}
                    </Button>
                  ) : (
                    <Button
                      key={to}
                      size="sm"
                      disabled={busy}
                      onClick={() => run(to)}
                    >
                      {to === "confirmed" ? (
                        <CheckCircle2 size={16} className="ms-1" />
                      ) : (
                        <Loader2 size={16} className="ms-1" />
                      )}
                      {STATUS_ACTION_LABEL[to]}
                    </Button>
                  )
                )}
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
    </>
  );
}
