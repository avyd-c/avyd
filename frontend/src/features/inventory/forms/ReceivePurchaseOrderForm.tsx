"use client";

import { useEffect, useState } from "react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { receivePurchaseOrder } from "@/store/purchaseOrder/action";
import { ensureReceiveKey } from "@/store/purchaseOrder/purchaseOrderSlice";
import {
  buildReceiveLines,
  buildReceivePurchaseOrderBody,
  newReceiveIdempotencyKey,
  poLineRemaining,
  type PurchaseOrderType,
  type ReceiveDraftLine,
} from "../purchases";
import { formatNumber } from "@/libs/price";
import { notifyError, notifySuccess } from "@/libs/toast";

const inputClass =
  "w-full py-2 px-3 rounded-xl border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-900 dark:text-stone-100 transition motion-reduce:transition-none focus:outline-none focus:ring-2 focus:ring-ember-500";
const labelClass = "text-sm font-medium text-stone-700 dark:text-stone-300";

/**
 * One delivery against a purchase order (#204): a quantity per open line
 * (partial is the point), optional batch number and expiry.
 *
 * Deliberate deviation from the RHF+zod convention (frontend/AGENTS.md §4):
 * the rows mirror the order's open lines and the validation/body construction
 * is the pure, vitest-covered `buildReceiveLines`/`buildReceivePurchaseOrderBody`.
 * A parallel zod schema would duplicate those rules with no DOM test to prove it.
 *
 * The idempotency key lives in the slice per purchase order, not in this
 * component: a retry after a timeout must reuse it, or the server could apply
 * the same delivery twice.
 */
export function ReceivePurchaseOrderForm({
  order,
  onClose,
}: {
  order: PurchaseOrderType;
  onClose: () => void;
}) {
  const dispatch = useAppDispatch();
  const pending = useAppSelector((state) => state.purchaseOrder.pending);
  // The key lives in the slice, keyed by purchase order, until a receive
  // succeeds: closing and reopening the form after a timeout must retry the
  // SAME delivery, or the server could apply it twice.
  const idempotencyKey = useAppSelector(
    (state) => state.purchaseOrder.receiveKeys[order.id]
  );
  const [drafts, setDrafts] = useState<Record<string, ReceiveDraftLine>>({});
  const [lineErrors, setLineErrors] = useState<Record<string, string>>({});
  const [generalError, setGeneralError] = useState<string | null>(null);

  useEffect(() => {
    if (!idempotencyKey) {
      dispatch(
        ensureReceiveKey({
          purchaseOrderId: order.id,
          key: newReceiveIdempotencyKey(),
        })
      );
    }
  }, [dispatch, order.id, idempotencyKey]);

  const openLines = order.items.filter((line) => poLineRemaining(line) > 0);

  const patch = (lineId: string, value: Partial<ReceiveDraftLine>) => {
    setDrafts((current) => ({
      ...current,
      [lineId]: { ...(current[lineId] ?? { qty: "" }), ...value },
    }));
  };

  const fillRemaining = () => {
    const next: Record<string, ReceiveDraftLine> = {};
    for (const line of openLines) {
      next[line.id] = {
        ...(drafts[line.id] ?? {}),
        qty: String(poLineRemaining(line)),
      };
    }
    setDrafts(next);
  };

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const built = buildReceiveLines(order.items, drafts);
    setLineErrors(built.lineErrors);
    setGeneralError(built.generalError);
    if (built.generalError) return;
    // The claim effect runs on mount; this only guards the first paint.
    if (!idempotencyKey) return;
    try {
      const res = await dispatch(
        receivePurchaseOrder(
          buildReceivePurchaseOrderBody({
            purchaseOrderId: order.id,
            idempotencyKey,
            items: built.items,
          })
        )
      ).unwrap();
      notifySuccess(res.message, "رسید ثبت شد");
      onClose();
    } catch (err) {
      notifyError(err);
    }
  };

  return (
    <form onSubmit={onSubmit}>
      <div className="p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-stone-600 dark:text-stone-300">
            فقط مقدارهایی را وارد کنید که واقعاً رسیده‌اند. سفارش پس از رسید
            جزئی باز می‌ماند.
          </p>
          <button
            type="button"
            onClick={fillRemaining}
            className="px-3 py-1.5 rounded-lg text-sm border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-stone-700 dark:text-stone-200 hover:border-ember-500 transition motion-reduce:transition-none cursor-pointer"
          >
            پر کردن باقی‌مانده
          </button>
        </div>

        {openLines.length === 0 && (
          <p className="rounded-xl border border-stone-200 dark:border-white/10 p-4 text-center text-sm text-stone-500 dark:text-stone-400">
            ردیف باز برای دریافت وجود ندارد.
          </p>
        )}

        {openLines.map((line) => {
          const remaining = poLineRemaining(line);
          return (
            <div
              key={line.id}
              className="rounded-xl border border-stone-200 dark:border-white/10 p-3 space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-stone-900 dark:text-stone-100">
                  {line.itemName}
                </span>
                <span className="text-xs text-stone-500 dark:text-stone-400">
                  سفارش‌شده {formatNumber(line.orderedQty)} {line.unit} • مانده{" "}
                  {formatNumber(remaining)} {line.unit}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div className="flex flex-col space-y-1">
                  <label
                    htmlFor={`receive-qty-${line.id}`}
                    className={labelClass}
                  >
                    مقدار رسیده ({line.unit})
                  </label>
                  <input
                    id={`receive-qty-${line.id}`}
                    dir="ltr"
                    inputMode="decimal"
                    value={drafts[line.id]?.qty ?? ""}
                    onChange={(e) => patch(line.id, { qty: e.target.value })}
                    placeholder="۰"
                    className={inputClass}
                  />
                </div>
                <div className="flex flex-col space-y-1">
                  <label
                    htmlFor={`receive-batch-${line.id}`}
                    className={labelClass}
                  >
                    شماره بچ
                    <span className="text-xs font-normal text-stone-500 dark:text-stone-400">
                      {" "}
                      (اختیاری)
                    </span>
                  </label>
                  <input
                    id={`receive-batch-${line.id}`}
                    dir="ltr"
                    value={drafts[line.id]?.batchNumber ?? ""}
                    onChange={(e) =>
                      patch(line.id, { batchNumber: e.target.value })
                    }
                    maxLength={60}
                    className={inputClass}
                  />
                </div>
                <div className="flex flex-col space-y-1">
                  <label
                    htmlFor={`receive-expiry-${line.id}`}
                    className={labelClass}
                  >
                    تاریخ انقضا
                    <span className="text-xs font-normal text-stone-500 dark:text-stone-400">
                      {" "}
                      (اختیاری)
                    </span>
                  </label>
                  <input
                    id={`receive-expiry-${line.id}`}
                    type="date"
                    dir="ltr"
                    value={drafts[line.id]?.expiryDate ?? ""}
                    onChange={(e) =>
                      patch(line.id, { expiryDate: e.target.value })
                    }
                    className={inputClass}
                  />
                </div>
              </div>
              {lineErrors[line.id] && (
                <p className="text-red-500 text-xs">{lineErrors[line.id]}</p>
              )}
            </div>
          );
        })}

        {generalError && <p className="text-red-500 text-sm">{generalError}</p>}
      </div>

      <div className="flex justify-end gap-2 border-t border-stone-200 dark:border-white/10 p-4">
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-2 text-sm rounded-xl bg-white dark:bg-night-800 border border-stone-300 dark:border-white/10 text-stone-700 dark:text-stone-200 hover:border-ember-500 cursor-pointer transition"
        >
          لغو
        </button>
        <button
          type="submit"
          disabled={pending || openLines.length === 0}
          className="px-4 py-2 text-sm rounded-xl bg-ember-500 text-white hover:bg-ember-600 cursor-pointer transition motion-reduce:transition-none disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {pending ? "در حال ثبت..." : "ثبت رسید"}
        </button>
      </div>
    </form>
  );
}
