"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Send,
  XCircle,
} from "lucide-react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  approveInventoryCount,
  cancelInventoryCount,
  deleteInventoryCount,
  getInventoryCount,
  submitInventoryCount,
} from "@/store/inventoryCount/action";
import { clearCurrent } from "@/store/inventoryCount/inventoryCountSlice";
import {
  countCanApprove,
  countCanCancel,
  countCanDelete,
  countCanSubmit,
  countIsComplete,
  countProgress,
  countVarianceBreakdown,
  inventoryCountStatusLabel,
  inventoryCountStatusTone,
} from "@/features/inventory/counts";
import { formatFaDate, formatFaDateTime, formatStockQty } from "@/features/inventory/stock";
import { isFeatureAllowed } from "@/store/subscription/format";
import PlanUpgradePrompt from "@/components/subscription/PlanUpgradePrompt";
import ConfirmDialog from "@/components/ConfirmDialog";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { notifyError, notifySuccess } from "@/libs/toast";
import { CountLinesEditor } from "@/features/inventory/forms/CountLinesEditor";
import { canUseCapability } from "@/features/employee/capabilities";

type ConfirmKind = "submit" | "approve" | "cancel" | "delete";

/** One stock count (#204): enter quantities, submit, approve, cancel. */
export default function InventoryCountDetailPage() {
  const params = useParams();
  const router = useRouter();
  const id = Array.isArray(params.id) ? params.id[0] : (params.id as string);
  const dispatch = useAppDispatch();
  const { current, pending } = useAppSelector((state) => state.inventoryCount);
  const planSnapshot = useAppSelector((state) => state.subscription.current);
  const user = useAppSelector((state) => state.user.user);
  const canWrite = canUseCapability(user, "inventory:write");
  const inventoryAllowed =
    planSnapshot === null ||
    isFeatureAllowed(planSnapshot.plan.limits, "inventory");

  const [confirmKind, setConfirmKind] = useState<ConfirmKind | null>(null);

  const load = useCallback(() => {
    if (!id) return;
    dispatch(getInventoryCount(id))
      .unwrap()
      .catch((err) => {
        notifyError(err);
        router.push("/dashboard/inventory/counts");
      });
  }, [dispatch, id, router]);

  useEffect(() => {
    if (inventoryAllowed) load();
    return () => {
      dispatch(clearCurrent());
    };
  }, [load, dispatch, inventoryAllowed]);

  const runConfirm = async () => {
    if (!current || !confirmKind) return;
    try {
      if (confirmKind === "submit") {
        const res = await dispatch(submitInventoryCount(current.id)).unwrap();
        notifySuccess(res.message, "شمارش برای تأیید ارسال شد");
      } else if (confirmKind === "approve") {
        const res = await dispatch(approveInventoryCount(current.id)).unwrap();
        notifySuccess(res.message, "شمارش تأیید و موجودی اصلاح شد");
      } else if (confirmKind === "cancel") {
        const res = await dispatch(cancelInventoryCount(current.id)).unwrap();
        notifySuccess(res.message, "شمارش لغو شد");
      } else {
        const res = await dispatch(deleteInventoryCount(current.id)).unwrap();
        notifySuccess(res.message, "شمارش حذف شد");
        router.push("/dashboard/inventory/counts");
      }
    } catch (err) {
      notifyError(err);
    } finally {
      setConfirmKind(null);
    }
  };

  const pageTitle = (
    <h1 className="text-xl font-bold text-stone-900 dark:text-stone-100">
      شمارش انبار
      {current && (
        <span className="text-sm font-normal text-stone-500 dark:text-stone-400">
          {" "}
          • {formatFaDate(current.createdAt)}
        </span>
      )}
    </h1>
  );

  if (!inventoryAllowed) {
    return (
      <div className="p-4 md:p-8 max-w-5xl mx-auto space-y-6">
        {pageTitle}
        <PlanUpgradePrompt
          title="شمارش انبار در پلن فعلی شما فعال نیست"
          description="برای شمارش موجودی انبار، پلن اشتراک خود را ارتقا دهید."
        />
      </div>
    );
  }

  const breakdown = current ? countVarianceBreakdown(current.lines) : null;
  const firstUncountedLine = current?.lines.find(
    (line) => line.countedQty === null
  );

  const confirmCopy: Record<
    ConfirmKind,
    { title: string; description: string; confirmText: string }
  > = {
    submit: {
      title: "ارسال شمارش برای تأیید",
      description: `${formatStockQty(
        (breakdown?.surplus ?? 0) + (breakdown?.shortage ?? 0)
      )} ردیف اختلاف دارد و موجودی هنوز تغییر نمی‌کند. پس از ارسال، شمارش قابل ویرایش نیست و برای تأیید می‌رود. ادامه می‌دهید؟`,
      confirmText: "بله، ثبت کن",
    },
    approve: {
      title: "تأیید شمارش و اصلاح موجودی",
      description: `با تأیید، موجودی انبار بر اساس اختلاف هر ردیف اصلاح می‌شود (${formatStockQty(
        breakdown?.surplus ?? 0
      )} ردیف اضافه، ${formatStockQty(
        breakdown?.shortage ?? 0
      )} ردیف کمبود). اختلاف نهایی بر اساس موجودی زنده هنگام تأیید محاسبه می‌شود. این عملیات قابل بازگشت نیست. ادامه می‌دهید؟`,
      confirmText: "تأیید و اعمال اختلاف‌ها",
    },
    cancel: {
      title: "لغو شمارش",
      description:
        "شمارش لغو می‌شود و هیچ تغییری در موجودی اعمال نمی‌شود. ادامه می‌دهید؟",
      confirmText: "بله، لغو کن",
    },
    delete: {
      title: "حذف پیش‌نویس شمارش",
      description: "این پیش‌نویس برای همیشه حذف می‌شود. ادامه می‌دهید؟",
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
        tone={
          confirmKind === "submit" || confirmKind === "approve"
            ? "default"
            : "destructive"
        }
        pending={pending}
        onConfirm={runConfirm}
        onCancel={() => setConfirmKind(null)}
      />

      <div className="space-y-6">
        <Link
          href="/dashboard/inventory/counts"
          className="inline-flex items-center gap-2 text-sm text-stone-500 dark:text-stone-400 hover:text-ember-600 dark:hover:text-ember-200 transition motion-reduce:transition-none"
        >
          <ArrowRight size={16} />
          بازگشت به شمارش‌های انبار
        </Link>

        {!current ? (
          <Card>
            <p className="text-center text-stone-500 dark:text-stone-400">
              {pending ? "در حال دریافت..." : "شمارشی پیدا نشد"}
            </p>
          </Card>
        ) : (
          <>
            <Card>
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    {pageTitle}
                    <Badge tone={inventoryCountStatusTone(current.status)}>
                      {inventoryCountStatusLabel(current.status)}
                    </Badge>
                  </div>
                  <p className="text-sm text-stone-500 dark:text-stone-400 mt-1">
                    {current.notes || "بدون توضیح"}
                    {current.countedAt &&
                      ` • ثبت نهایی ${formatFaDateTime(current.countedAt)}`}
                    {current.approvedAt &&
                      ` • تأیید ${formatFaDateTime(current.approvedAt)}`}
                  </p>
                </div>
                {canWrite && (
                  <div className="flex flex-wrap gap-2">
                    {countCanSubmit(current) && (
                      <Button
                        type="button"
                        size="sm"
                        disabled={pending}
                        onClick={() => setConfirmKind("submit")}
                        className="gap-1.5"
                      >
                        <Send size={16} />
                        ارسال برای تأیید
                      </Button>
                    )}
                    {countCanApprove(current.status) && (
                      <Button
                        type="button"
                        size="sm"
                        disabled={pending}
                        onClick={() => setConfirmKind("approve")}
                        className="gap-1.5"
                      >
                        <ClipboardCheck size={16} />
                        تأیید و اصلاح موجودی
                      </Button>
                    )}
                    {countCanCancel(current.status) && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={pending}
                        onClick={() => setConfirmKind("cancel")}
                        className="gap-1.5"
                      >
                        <XCircle size={16} />
                        لغو
                      </Button>
                    )}
                    {countCanDelete(current.status) && (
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

              {canWrite && current.status === "draft" && !countIsComplete(current) && (
                <p className="mt-3 text-sm text-amber-700 dark:text-amber-300">
                  برای ارسال برای تأیید، مقدار شمارش همه ردیف‌ها را وارد و ذخیره کنید.
                  {firstUncountedLine && (
                    <>
                      {" "}
                      <button
                        type="button"
                        onClick={() => {
                          // Desktop table and phone cards render the same row
                          // twice (one hidden); jump to the visible copy.
                          const nodes = document.querySelectorAll<HTMLElement>(
                            `[data-count-line="${firstUncountedLine.id}"]`
                          );
                          const el =
                            Array.from(nodes).find(
                              (n) => n.offsetParent !== null
                            ) ?? nodes[0];
                          el?.scrollIntoView({ block: "center" });
                          el?.focus({ preventScroll: true });
                        }}
                        className="inline-flex min-h-11 items-center font-medium text-ember-700 dark:text-ember-200 underline underline-offset-4 transition motion-reduce:transition-none cursor-pointer"
                      >
                        رفتن به ردیف‌های شمارش‌نشده
                      </button>
                    </>
                  )}
                </p>
              )}

              <div className="mt-5 grid grid-cols-2 md:grid-cols-4 gap-3">
                <div className="rounded-xl border border-stone-200 dark:border-white/10 p-3">
                  <p className="text-xs text-stone-500 dark:text-stone-400">
                    پیشرفت شمارش
                  </p>
                  <div className="mt-2 h-2 w-full rounded-full bg-stone-200 dark:bg-white/10">
                    <div
                      className="h-full rounded-full bg-ember-500"
                      style={{ width: `${countProgress(current)}%` }}
                    />
                  </div>
                  <p className="mt-1 text-sm font-semibold text-stone-900 dark:text-stone-100">
                    {formatStockQty(countProgress(current))}٪
                  </p>
                </div>
                <div className="rounded-xl border border-stone-200 dark:border-white/10 p-3">
                  <p className="text-xs text-stone-500 dark:text-stone-400">
                    ردیف‌های اضافه
                  </p>
                  <p className="mt-1 text-lg font-bold text-green-600 dark:text-green-400">
                    {formatStockQty(breakdown?.surplus ?? 0)}
                  </p>
                </div>
                <div className="rounded-xl border border-stone-200 dark:border-white/10 p-3">
                  <p className="text-xs text-stone-500 dark:text-stone-400">
                    ردیف‌های کمبود
                  </p>
                  <p className="mt-1 text-lg font-bold text-red-600 dark:text-red-400">
                    {formatStockQty(breakdown?.shortage ?? 0)}
                  </p>
                </div>
                <div className="rounded-xl border border-stone-200 dark:border-white/10 p-3">
                  <p className="text-xs text-stone-500 dark:text-stone-400">
                    شمارش‌نشده
                  </p>
                  <p className="mt-1 text-lg font-bold text-stone-900 dark:text-stone-100">
                    {formatStockQty(breakdown?.uncounted ?? 0)}
                  </p>
                </div>
              </div>

              {current.status === "approved" && (
                <p className="mt-4 inline-flex items-center gap-2 text-sm text-green-700 dark:text-green-400">
                  <CheckCircle2 size={16} />
                  موجودی انبار بر اساس این شمارش اصلاح شده است
                  {current.resultingGroupId ? " (یک تراکنش گروهی)" : ""}.
                </p>
              )}
            </Card>

            <Card>
              <h2 className="text-lg font-semibold text-stone-900 dark:text-stone-100 mb-4">
                ردیف‌های شمارش
              </h2>
              <CountLinesEditor count={current} />
            </Card>
          </>
        )}
      </div>
    </>
  );
}
