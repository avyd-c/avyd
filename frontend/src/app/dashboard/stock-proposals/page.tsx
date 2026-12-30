"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Check, Package, RefreshCw, X } from "lucide-react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  approveProposal,
  createProposal,
  getProposals,
  rejectProposal,
} from "@/store/stockProposal/action";
import { getInventoryItems } from "@/store/inventory/action";
import { getCurrentPlan } from "@/store/subscription/action";
import {
  featureGate,
  upgradeTargetForFeature,
} from "@/store/subscription/format";
import { isEmployeeRole } from "@/store/user/role";
import { canUseCapability } from "@/features/employee/capabilities";
import {
  PROPOSAL_KIND_OPTIONS,
  PROPOSAL_STATUS_OPTIONS,
  proposalKindLabel,
  proposalStatusLabel,
  createProposalSchema,
  type CreateProposalInput,
  type CreateProposalValues,
} from "@/features/stock-proposal/schemas";
import { notifySuccess, notifyError } from "@/libs/toast";
import { getApiMessage } from "@/libs/api-errors";
import { formatFaDateTime } from "@/features/order/constants";
import { formatNumber } from "@/libs/price";
import ConfirmDialog from "@/components/ConfirmDialog";
import Pagination from "@/components/dashboard/Pagination";
import PlanUpgradePrompt from "@/components/subscription/PlanUpgradePrompt";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import type { DsTone } from "@/libs/ds";

const PAGE_SIZE = 10;

/** Local proposal-status map: pending → warning, approved → success, rejected → danger. */
const proposalStatusToTone = (status: string): DsTone => {
  switch (status) {
    case "pending":
      return "warning";
    case "approved":
      return "success";
    case "rejected":
      return "danger";
    default:
      return "info";
  }
};

type PageState = "loading" | "ready" | "error";

export default function StockProposalsPage() {
  const dispatch = useAppDispatch();
  const { items, total, pending, error } = useAppSelector((s) => s.stockProposal);
  const user = useAppSelector((s) => s.user.user);
  const role = user?.role;
  const inventoryItems = useAppSelector((s) => s.inventory.items);
  const isEmployee = isEmployeeRole(role);
  const canWrite = canUseCapability(user, "inventory:write");
  const canDecide = !isEmployee && canWrite;
  // `/subscription/me` resolves the caller's own row; for an employee that is
  // their (plan-less) staff identity, not the tenant's plan the backend
  // enforces. Staff pages skip the client gate instead of guessing «free».
  const planGated = !isEmployee;
  const currentPlan = useAppSelector((s) => s.subscription.current);
  const plans = useAppSelector((s) => s.subscription.plans);
  const planPending = useAppSelector((s) => s.subscription.pending);

  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [pageState, setPageState] = useState<PageState>("loading");
  const [deciding, setDeciding] = useState<string | null>(null);
  const [rejectId, setRejectId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [planChecked, setPlanChecked] = useState(currentPlan !== null);

  /*
    Proposals read and write inventory, and approving one writes stock, so the
    whole page is behind the `inventory` feature. Resolve the plan once if the
    layout bootstrap has not; while it is unknown nothing gated is dispatched.
  */
  useEffect(() => {
    if (!planGated || currentPlan !== null || planChecked || planPending) return;
    let active = true;
    dispatch(getCurrentPlan())
      .unwrap()
      .catch(() => undefined)
      .finally(() => {
        if (active) setPlanChecked(true);
      });
    return () => {
      active = false;
    };
  }, [dispatch, currentPlan, planChecked, planPending, planGated]);

  const planReady = !planGated || currentPlan !== null || planChecked;
  const inventoryGate = featureGate(currentPlan?.plan.limits, "inventory");
  const inventoryAllowed = !planGated || inventoryGate === "allowed";

  const retryPlan = () => {
    dispatch(getCurrentPlan())
      .unwrap()
      .catch(() => undefined)
      .finally(() => setPlanChecked(true));
  };

  const form = useForm<CreateProposalInput, unknown, CreateProposalValues>({
    resolver: zodResolver(createProposalSchema),
    mode: "onChange",
    defaultValues: { kind: "STOCK_IN", qty: 1, unit: "عدد", notes: "" },
  });
  const watchedKind = form.watch("kind");

  const itemsEmptyRef = useRef(true);
  itemsEmptyRef.current = items.length === 0;

  const load = useCallback(() => {
    if (!inventoryAllowed) return;
    if (itemsEmptyRef.current) setPageState("loading");
    dispatch(
      getProposals({
        status: status || undefined,
        page,
        limit: PAGE_SIZE,
      }),
    )
      .unwrap()
      .then(() => setPageState("ready"))
      .catch((err) => {
        if (itemsEmptyRef.current) setPageState("error");
        else notifyError(err, "بروزرسانی پیشنهادها انجام نشد");
      });
  }, [dispatch, status, page, inventoryAllowed]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    setPage(1);
  }, [status]);

  useEffect(() => {
    if (!inventoryAllowed || !canWrite) return;
    // Item dropdown for the employee propose form.
    dispatch(getInventoryItems({ includeInactive: false, page: 1, limit: 100 }));
  }, [dispatch, inventoryAllowed, canWrite]);

  const submitProposal = (values: CreateProposalValues) => {
    dispatch(createProposal(values))
      .unwrap()
      .then((res) => {
        notifySuccess(res.message, "پیشنهاد ثبت شد");
        form.reset({ kind: "STOCK_IN", qty: 1, unit: "عدد", notes: "" });
        setShowForm(false);
        load();
      })
      .catch((err) => notifyError(err, "ثبت پیشنهاد انجام نشد"));
  };

  const doApprove = (id: string) => {
    setDeciding(id);
    dispatch(approveProposal(id))
      .unwrap()
      .then((res) => {
        notifySuccess(res.message, "پیشنهاد تأیید شد");
        load();
      })
      .catch((err) => {
        notifyError(err, "تأیید پیشنهاد انجام نشد");
        void load();
      })
      .finally(() => setDeciding(null));
  };

  const doReject = () => {
    if (!rejectId) return;
    setDeciding(rejectId);
    dispatch(rejectProposal(rejectId))
      .unwrap()
      .then((res) => {
        notifySuccess(res.message, "پیشنهاد رد شد");
        load();
      })
      .catch((err) => {
        notifyError(err, "رد پیشنهاد انجام نشد");
        void load();
      })
      .finally(() => {
        setDeciding(null);
        setRejectId(null);
      });
  };

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const fieldClass =
    "w-full py-2 px-3 rounded-lg border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none transition motion-reduce:transition-none text-sm text-stone-800 dark:text-stone-100";
  const labelClass = "text-sm font-medium text-stone-700 dark:text-stone-300";

  // The plan gate and the ready view are the same route; one heading literal
  // keeps it at exactly one H1 whichever branch renders.
  const pageTitle = (
    <h1 className="text-lg font-bold text-stone-900 dark:text-stone-100 flex items-center gap-2">
      <Package size={20} className="text-ember-600 dark:text-ember-200" />
      پیشنهادهای انبار
    </h1>
  );

  if (!planReady || (planGated && inventoryGate !== "allowed")) {
    return (
      <div className="space-y-6">
        {pageTitle}
        {!planReady ? (
          <Card>
            <p className="text-sm text-stone-500 dark:text-stone-400">
              در حال بررسی پلن اشتراک...
            </p>
          </Card>
        ) : inventoryGate === "unknown" ? (
          <Card className="space-y-3">
            <p className="text-sm text-red-600 dark:text-red-400">
              دریافت اطلاعات پلن اشتراک ناموفق بود.
            </p>
            <Button type="button" onClick={retryPlan}>
              تلاش مجدد
            </Button>
          </Card>
        ) : (
          <PlanUpgradePrompt
            title="انبارداری در پلن فعلی شما فعال نیست"
            description="پیشنهادهای انبار به انبارداری وابسته‌اند؛ برای ثبت و تأیید پیشنهاد، پلن اشتراک خود را ارتقا دهید."
            requiredPlan={upgradeTargetForFeature(plans, "inventory")}
          />
        )}
      </div>
    );
  }

  return (
    <>
      <ConfirmDialog
        isOpen={canDecide && !!rejectId}
        title="رد پیشنهاد"
        description="این پیشنهاد رد شود؟ هیچ سندی در دفتر انبار نوشته نمی‌شود."
        confirmText="بله، رد کن"
        cancelText="انصراف"
        pending={deciding !== null}
        tone="default"
        onConfirm={doReject}
        onCancel={() => setRejectId(null)}
      />

      <div className="space-y-6">
        <Card>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
            {pageTitle}
            <div className="flex items-center gap-2 flex-wrap">
              {isEmployee && canWrite && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setShowForm((v) => !v)}
                >
                  {showForm ? "بستن فرم" : "ثبت پیشنهاد"}
                </Button>
              )}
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
          </div>

          {/* Employee-only propose form — requires inventory:write. */}
          {isEmployee && canWrite && showForm && (
            <form
              onSubmit={form.handleSubmit(submitProposal)}
              className="mb-6 grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-xl border border-stone-200 dark:border-white/10 bg-stone-50 dark:bg-white/5 p-4"
            >
              <div className="flex flex-col space-y-1">
                <label className={labelClass}>
                  کالا
                </label>
                <select
                  {...form.register("itemId")}
                  className={fieldClass}
                >
                  <option value="">انتخاب کنید</option>
                  {inventoryItems.map((it) => (
                    <option key={it._id} value={it._id}>
                      {it.name}
                    </option>
                  ))}
                </select>
                {form.formState.errors.itemId && (
                  <p className="text-red-600 dark:text-red-400 text-sm">{form.formState.errors.itemId.message}</p>
                )}
              </div>
              <div className="flex flex-col space-y-1">
                <label className={labelClass}>
                  نوع پیشنهاد
                </label>
                <select
                  {...form.register("kind")}
                  className={fieldClass}
                >
                  {PROPOSAL_KIND_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col space-y-1">
                <label className={labelClass}>
                  مقدار
                </label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  {...form.register("qty")}
                  className={fieldClass}
                />
                {form.formState.errors.qty && (
                  <p className="text-red-600 dark:text-red-400 text-sm">{form.formState.errors.qty.message}</p>
                )}
              </div>
              <div className="flex flex-col space-y-1">
                <label className={labelClass}>
                  واحد
                </label>
                <input
                  {...form.register("unit")}
                  placeholder="عدد، kg، ..."
                  className={fieldClass}
                />
              </div>
              {watchedKind === "STOCK_IN" && (
                <div className="flex flex-col space-y-1">
                  <label className={labelClass}>
                    قیمت واحد
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    {...form.register("unitPrice")}
                    className={fieldClass}
                  />
                  {form.formState.errors.unitPrice && (
                    <p className="text-red-600 dark:text-red-400 text-sm">{form.formState.errors.unitPrice.message}</p>
                  )}
                </div>
              )}
              {watchedKind === "ADJUSTMENT" && (
                <div className="flex flex-col space-y-1">
                  <label className={labelClass}>
                    جهت اصلاح
                  </label>
                  <select
                    {...form.register("adjustmentDirection")}
                    className={fieldClass}
                  >
                    <option value="">انتخاب کنید</option>
                    <option value="IN">افزایش</option>
                    <option value="OUT">کاهش</option>
                  </select>
                  {form.formState.errors.adjustmentDirection && (
                    <p className="text-red-600 dark:text-red-400 text-sm">{form.formState.errors.adjustmentDirection.message}</p>
                  )}
                </div>
              )}
              <div className="flex flex-col space-y-1 sm:col-span-2">
                <label className={labelClass}>
                  توضیحات
                </label>
                <textarea
                  rows={2}
                  maxLength={500}
                  {...form.register("notes")}
                  placeholder="توضیح اختیاری..."
                  className={fieldClass}
                />
              </div>
              <div className="sm:col-span-2 flex justify-end">
                <Button
                  type="submit"
                  size="sm"
                  disabled={form.formState.isSubmitting || pending}
                >
                  {form.formState.isSubmitting ? "لطفا صبر کنید..." : "ثبت پیشنهاد"}
                </Button>
              </div>
            </form>
          )}

          <div className="flex flex-wrap gap-2 mb-4">
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="w-full sm:w-44 py-2 px-3 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none text-sm text-stone-800 dark:text-stone-100"
              aria-label="فیلتر وضعیت"
            >
              <option value="">همه وضعیت‌ها</option>
              {PROPOSAL_STATUS_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {pageState === "loading" ? (
            <p className="text-center py-10 text-sm text-stone-500 dark:text-stone-400">
              در حال دریافت...
            </p>
          ) : pageState === "error" ? (
            <div className="text-center py-10 space-y-3">
              <p className="text-sm text-red-600 dark:text-red-400">
                {error ? getApiMessage(error, "دریافت پیشنهادها انجام نشد") : "دریافت پیشنهادها انجام نشد"}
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
                    <th className="px-4 py-3">کالا</th>
                    <th className="px-4 py-3 text-center">نوع</th>
                    <th className="px-4 py-3 text-center">مقدار</th>
                    <th className="px-4 py-3 text-center">وضعیت</th>
                    <th className="px-4 py-3 text-center">زمان</th>
                    {/* Owner-only decision column — never rendered for employees. */}
                    {canDecide && <th className="px-4 py-3 text-center">اکشن</th>}
                  </tr>
                </thead>
                <tbody>
                  {items.length === 0 ? (
                    <tr>
                      <td colSpan={canDecide ? 6 : 5} className="text-center py-6 text-stone-500 dark:text-stone-400">
                        پیشنهادی پیدا نشد
                      </td>
                    </tr>
                  ) : (
                    items.map((p) => (
                      <tr
                        key={p.id}
                        className="border-b border-stone-100 dark:border-white/5 hover:bg-stone-50 dark:hover:bg-white/5 transition-colors motion-reduce:transition-none"
                      >
                        <td className="px-4 py-3 text-stone-900 dark:text-stone-100">
                          {p.itemNameSnapshot}
                          {p.notes && (
                            <span className="block text-xs text-stone-500 dark:text-stone-400 truncate max-w-xs">
                              {p.notes}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-center">
                          <Badge tone="neutral">
                            {proposalKindLabel(p.kind)}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-center text-stone-600 dark:text-stone-300 whitespace-nowrap">
                          {formatNumber(p.qty)} {p.unit}
                        </td>
                        <td className="px-4 py-3 text-center">
                          <Badge tone={proposalStatusToTone(p.status)}>
                            {proposalStatusLabel(p.status)}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-center text-stone-600 dark:text-stone-300 whitespace-nowrap">
                          {formatFaDateTime(p.createdAt, { monthName: true })}
                        </td>
                        {canDecide && (
                          <td className="px-4 py-3 text-center">
                            {p.status === "pending" ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => doApprove(p.id)}
                                  disabled={deciding !== null}
                                  title="تأیید"
                                  aria-label="تأیید پیشنهاد"
                                  className="p-2 rounded-lg hover:bg-green-500/10 text-green-600 dark:text-green-400 transition motion-reduce:transition-none cursor-pointer disabled:opacity-50"
                                >
                                  <Check size={18} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setRejectId(p.id)}
                                  disabled={deciding !== null}
                                  title="رد"
                                  aria-label="رد پیشنهاد"
                                  className="p-2 rounded-lg hover:bg-red-500/10 text-red-600 dark:text-red-400 transition motion-reduce:transition-none cursor-pointer disabled:opacity-50"
                                >
                                  <X size={18} />
                                </button>
                              </div>
                            ) : (
                              <span className="text-xs text-stone-500 dark:text-stone-400">—</span>
                            )}
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
              <Pagination
                currentPage={page}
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
