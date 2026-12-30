"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  PackageCheck,
  XCircle,
} from "lucide-react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  approvePurchaseOrder,
  cancelPurchaseOrder,
  deletePurchaseOrder,
  getPurchaseOrder,
} from "@/store/purchaseOrder/action";
import {
  clearCurrent,
  clearReceipt,
} from "@/store/purchaseOrder/purchaseOrderSlice";
import {
  poCanApprove,
  poCanCancel,
  poCanDelete,
  poCanReceive,
  poLineRemaining,
  poProgress,
  purchaseOrderStatusLabel,
  purchaseOrderStatusTone,
} from "@/features/inventory/purchases";
import {
  formatFaDate,
  formatFaDateTime,
  formatStockQty,
} from "@/features/inventory/stock";
import { isFeatureAllowed } from "@/store/subscription/format";
import PlanUpgradePrompt from "@/components/subscription/PlanUpgradePrompt";
import ConfirmDialog from "@/components/ConfirmDialog";
import Modal from "@/components/Modal";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { notifyError, notifySuccess } from "@/libs/toast";
import { formatPrice } from "@/libs/price";
import { ReceivePurchaseOrderForm } from "@/features/inventory/forms/ReceivePurchaseOrderForm";
import { canUseCapability } from "@/features/employee/capabilities";

type ConfirmKind = "approve" | "cancel" | "delete";

/** One purchase order (#204): lines, progress, approve/cancel/receive. */
export default function PurchaseOrderDetailPage() {
  const params = useParams();
  const router = useRouter();
  const id = Array.isArray(params.id) ? params.id[0] : (params.id as string);
  const dispatch = useAppDispatch();
  const { current, pending, lastReceipt } = useAppSelector(
    (state) => state.purchaseOrder
  );
  const planSnapshot = useAppSelector((state) => state.subscription.current);
  const user = useAppSelector((state) => state.user.user);
  const canWrite = canUseCapability(user, "inventory:write");
  const inventoryAllowed =
    planSnapshot === null ||
    isFeatureAllowed(planSnapshot.plan.limits, "inventory");

  const [confirmKind, setConfirmKind] = useState<ConfirmKind | null>(null);
  const [receiveOpen, setReceiveOpen] = useState(false);

  const load = useCallback(() => {
    if (!id) return;
    dispatch(getPurchaseOrder(id))
      .unwrap()
      .catch((err) => {
        notifyError(err);
        router.push("/dashboard/purchases");
      });
  }, [dispatch, id, router]);

  useEffect(() => {
    if (inventoryAllowed) load();
    return () => {
      dispatch(clearCurrent());
      dispatch(clearReceipt());
    };
  }, [load, dispatch, inventoryAllowed]);

  const runConfirm = async () => {
    if (!current || !confirmKind) return;
    try {
      if (confirmKind === "approve") {
        const res = await dispatch(approvePurchaseOrder(current.id)).unwrap();
        notifySuccess(res.message, "سفارش خرید تأیید شد");
      } else if (confirmKind === "cancel") {
        const res = await dispatch(
          cancelPurchaseOrder({ purchaseOrderId: current.id })
        ).unwrap();
        notifySuccess(res.message, "سفارش خرید لغو شد");
      } else {
        const res = await dispatch(deletePurchaseOrder(current.id)).unwrap();
        notifySuccess(res.message, "سفارش خرید حذف شد");
        router.push("/dashboard/purchases");
      }
    } catch (err) {
      notifyError(err);
    } finally {
      setConfirmKind(null);
    }
  };

  const pageTitle = (
    <h1 className="text-xl font-bold text-stone-900 dark:text-stone-100">
      {current?.supplierName ?? "سفارش خرید"}
    </h1>
  );

  if (!inventoryAllowed) {
    return (
      <div className="p-4 md:p-8 max-w-5xl mx-auto space-y-6">
        {pageTitle}
        <PlanUpgradePrompt
          title="سفارش خرید در پلن فعلی شما فعال نیست"
          description="برای ثبت سفارش خرید و رسید کالا، پلن اشتراک خود را ارتقا دهید."
        />
      </div>
    );
  }

  const confirmCopy: Record<
    ConfirmKind,
    { title: string; description: string; confirmText: string }
  > = {
    approve: {
      title: "تأیید سفارش خرید",
      description:
        "پس از تأیید، ردیف‌های سفارش قابل ویرایش نیستند و امکان ثبت رسید فعال می‌شود. ادامه می‌دهید؟",
      confirmText: "بله، تأیید کن",
    },
    cancel: {
      title: "لغو سفارش خرید",
      description:
        "سفارش لغو می‌شود و دیگر قابل دریافت نیست. موجودی هیچ کالایی تغییر نمی‌کند. ادامه می‌دهید؟",
      confirmText: "بله، لغو کن",
    },
    delete: {
      title: "حذف پیش‌نویس سفارش خرید",
      description:
        "این پیش‌نویس برای همیشه حذف می‌شود. برای سفارش تأییدشده از «لغو» استفاده کنید. ادامه می‌دهید؟",
      confirmText: "بله، حذف کن",
    },
  };

  return (
    <>
      <ConfirmDialog
        isOpen={canWrite && confirmKind !== null}
        title={confirmKind ? confirmCopy[confirmKind].title : undefined}
        description={
          confirmKind ? confirmCopy[confirmKind].description : undefined
        }
        confirmText={
          confirmKind ? confirmCopy[confirmKind].confirmText : undefined
        }
        cancelText="لغو"
        tone={confirmKind === "approve" ? "default" : "destructive"}
        pending={pending}
        onConfirm={runConfirm}
        onCancel={() => setConfirmKind(null)}
      />
      <Modal
        isOpen={canWrite && receiveOpen}
        onClose={() => setReceiveOpen(false)}
        title="ثبت رسید کالا"
        maxWidth="max-w-lg"
        mobileSheet
      >
        {current && (
          <ReceivePurchaseOrderForm
            order={current}
            onClose={() => setReceiveOpen(false)}
          />
        )}
      </Modal>

      <div className="space-y-6">
        <Link
          href="/dashboard/purchases"
          className="inline-flex items-center gap-2 text-sm text-stone-500 dark:text-stone-400 hover:text-ember-600 dark:hover:text-ember-200 transition motion-reduce:transition-none"
        >
          <ArrowRight size={16} />
          بازگشت به سفارش‌های خرید
        </Link>

        {!current ? (
          <Card>
            <p className="text-center text-stone-500 dark:text-stone-400">
              {pending ? "در حال دریافت..." : "سفارش خریدی پیدا نشد"}
            </p>
          </Card>
        ) : (
          <>
            {lastReceipt && (
              <div
                role="status"
                className="flex flex-wrap items-center gap-2 rounded-xl border border-green-500/30 bg-green-500/10 px-3 py-2 text-sm text-green-800 dark:border-green-400/30 dark:bg-green-500/15 dark:text-green-300"
              >
                <PackageCheck size={18} className="shrink-0" />
                <span className="min-w-0">
                  رسید {formatFaDateTime(lastReceipt.receipt.receivedAt)} ثبت
                  شد
                  {lastReceipt.replayed
                    ? " (این رسید قبلاً ثبت شده بود و دوباره اعمال نشد)"
                    : ` (${formatStockQty(lastReceipt.receipt.lines.length)} ردیف)`}
                  .
                </span>
              </div>
            )}

            <Card>
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    {pageTitle}
                    <Badge tone={purchaseOrderStatusTone(current.status)}>
                      {purchaseOrderStatusLabel(current.status)}
                    </Badge>
                  </div>
                  <p className="text-sm text-stone-500 dark:text-stone-400 mt-1">
                    ثبت {formatFaDate(current.createdAt)}
                    {current.approvedAt &&
                      ` • تأیید ${formatFaDate(current.approvedAt)}`}
                    {current.receivedAt &&
                      ` • آخرین دریافت ${formatFaDate(current.receivedAt)}`}
                  </p>
                  {current.notes && (
                    <p className="text-sm text-stone-600 dark:text-stone-300 mt-2">
                      {current.notes}
                    </p>
                  )}
                  {current.status === "cancelled" && (
                    <p className="text-sm text-red-600 dark:text-red-400 mt-2">
                      لغو شده
                      {current.cancelReason
                        ? `: ${current.cancelReason}`
                        : ""}
                    </p>
                  )}
                </div>
                {canWrite && (
                  <div className="flex flex-wrap gap-2">
                    {poCanApprove(current.status) && (
                      <Button
                        type="button"
                        size="sm"
                        disabled={pending}
                        onClick={() => setConfirmKind("approve")}
                        className="gap-1.5"
                      >
                        <CheckCircle2 size={16} />
                        تأیید سفارش
                      </Button>
                    )}
                    {poCanReceive(current.status) && (
                      <Button
                        type="button"
                        size="sm"
                        disabled={pending}
                        onClick={() => setReceiveOpen(true)}
                        className="gap-1.5"
                      >
                        <PackageCheck size={16} />
                        ثبت رسید
                      </Button>
                    )}
                    {poCanCancel(current.status) && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={pending}
                        onClick={() => setConfirmKind("cancel")}
                        className="gap-1.5"
                      >
                        <XCircle size={16} />
                        لغو سفارش
                      </Button>
                    )}
                    {poCanDelete(current.status) && (
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        disabled={pending}
                        onClick={() => setConfirmKind("delete")}
                      >
                        حذف پیش‌نویس
                      </Button>
                    )}
                  </div>
                )}
              </div>

              <div className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="rounded-xl border border-stone-200 dark:border-white/10 p-3">
                  <p className="text-xs text-stone-500 dark:text-stone-400">
                    مبلغ کل سفارش
                  </p>
                  <p className="mt-1 text-lg font-bold text-stone-900 dark:text-stone-100">
                    {formatPrice(current.totalAmount)}
                  </p>
                </div>
                <div className="rounded-xl border border-stone-200 dark:border-white/10 p-3">
                  <p className="text-xs text-stone-500 dark:text-stone-400">
                    ارزش دریافت‌شده
                  </p>
                  <p className="mt-1 text-lg font-bold text-stone-900 dark:text-stone-100">
                    {formatPrice(current.receivedAmount)}
                  </p>
                </div>
                <div className="rounded-xl border border-stone-200 dark:border-white/10 p-3">
                  <p className="text-xs text-stone-500 dark:text-stone-400">
                    پیشرفت دریافت
                  </p>
                  <div className="mt-2 h-2 w-full rounded-full bg-stone-200 dark:bg-white/10">
                    <div
                      className="h-full rounded-full bg-ember-500"
                      style={{ width: `${poProgress(current)}%` }}
                    />
                  </div>
                  <p className="mt-1 text-sm font-semibold text-stone-900 dark:text-stone-100">
                    {formatStockQty(poProgress(current))}٪
                  </p>
                </div>
              </div>
            </Card>

            <Card>
              <h2 className="text-lg font-semibold text-stone-900 dark:text-stone-100 mb-4">
                ردیف‌های سفارش
              </h2>

              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-sm text-right">
                  <thead className="text-xs uppercase text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-white/10">
                    <tr>
                      <th className="px-4 py-3">کالا</th>
                      <th className="px-4 py-3 text-center">سفارش‌شده</th>
                      <th className="px-4 py-3 text-center">دریافت‌شده</th>
                      <th className="px-4 py-3 text-center">مانده</th>
                      <th className="px-4 py-3 text-center">قیمت واحد</th>
                      <th className="px-4 py-3 text-center">جمع ردیف</th>
                    </tr>
                  </thead>
                  <tbody>
                    {current.items.map((line) => (
                      <tr
                        key={line.id}
                        className="border-b border-stone-100 dark:border-white/5"
                      >
                        <td className="px-4 py-3 font-medium text-stone-900 dark:text-stone-100">
                          {line.itemName}
                        </td>
                        <td className="px-4 py-3 text-center text-stone-600 dark:text-stone-300 whitespace-nowrap">
                          {formatStockQty(line.orderedQty)} {line.unit}
                        </td>
                        <td className="px-4 py-3 text-center text-stone-600 dark:text-stone-300 whitespace-nowrap">
                          {formatStockQty(line.receivedQty)} {line.unit}
                        </td>
                        <td className="px-4 py-3 text-center font-semibold text-stone-900 dark:text-stone-100 whitespace-nowrap">
                          {formatStockQty(poLineRemaining(line))} {line.unit}
                        </td>
                        <td className="px-4 py-3 text-center text-stone-600 dark:text-stone-300 whitespace-nowrap">
                          {formatPrice(line.unitPrice)}
                        </td>
                        <td className="px-4 py-3 text-center text-stone-900 dark:text-stone-100 whitespace-nowrap">
                          {formatPrice(line.lineTotal)}
                        </td>
                      </tr>
                    ))}
                    {current.items.length === 0 && (
                      <tr>
                        <td
                          colSpan={6}
                          className="text-center py-6 text-stone-500 dark:text-stone-400"
                        >
                          ردیفی ثبت نشده است
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {/* Phone cards */}
              <div className="md:hidden space-y-2">
                {current.items.map((line) => (
                  <div
                    key={line.id}
                    className="rounded-xl border border-stone-200 dark:border-white/10 p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium text-stone-900 dark:text-stone-100">
                        {line.itemName}
                      </span>
                      <Badge
                        tone={
                          poLineRemaining(line) === 0 ? "success" : "warning"
                        }
                      >
                        {poLineRemaining(line) === 0 ? "کامل" : "باز"}
                      </Badge>
                    </div>
                    <div className="mt-2 grid grid-cols-3 gap-2 text-xs text-stone-500 dark:text-stone-400">
                      <span>
                        سفارش
                        <b className="block text-sm text-stone-900 dark:text-stone-100">
                          {formatStockQty(line.orderedQty)} {line.unit}
                        </b>
                      </span>
                      <span>
                        دریافت
                        <b className="block text-sm text-stone-900 dark:text-stone-100">
                          {formatStockQty(line.receivedQty)} {line.unit}
                        </b>
                      </span>
                      <span>
                        مانده
                        <b className="block text-sm text-stone-900 dark:text-stone-100">
                          {formatStockQty(poLineRemaining(line))} {line.unit}
                        </b>
                      </span>
                    </div>
                    <p className="mt-2 text-xs text-stone-500 dark:text-stone-400">
                      قیمت واحد {formatPrice(line.unitPrice)} • جمع{" "}
                      {formatPrice(line.lineTotal)}
                    </p>
                  </div>
                ))}
              </div>
            </Card>
          </>
        )}
      </div>
    </>
  );
}
