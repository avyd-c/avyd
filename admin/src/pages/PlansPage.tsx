import { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Edit,
  Layers,
  RefreshCw,
  XCircle,
} from "lucide-react";
import Modal from "@/components/Modal";
import StatCard from "@/components/StatCard";
import { Badge } from "@/components/Badge";
import { activeTone } from "@/libs/page-state";
import { EditPlanForm } from "@/components/EditPlanForm";
import { usePlansStore } from "@/stores/plans-store";
import { formatNumber, formatPrice } from "@/libs/format";
import type { Plan, PlanLimits } from "@/schemas/plan";

/** `null` is a real state here: an unlimited quota. `0` is a real zero. */
const QUOTA_COLUMNS: Array<{
  label: string;
  read: (limits: PlanLimits) => number | null;
}> = [
  { label: "منو", read: (l) => l.menus },
  { label: "دسته‌بندی", read: (l) => l.categories },
  { label: "آیتم", read: (l) => l.items },
  { label: "درخواست هوش مصنوعی", read: (l) => l.aiRequestsPerMonth },
  { label: "کارمند", read: (l) => l.employees },
  { label: "صندوق", read: (l) => l.cashRegisters },
];

const FEATURE_COLUMNS: Array<{
  label: string;
  read: (limits: PlanLimits) => boolean;
}> = [
  { label: "سفارش", read: (l) => l.orders },
  { label: "انبار", read: (l) => l.inventory },
  { label: "رسید", read: (l) => l.receipts },
  { label: "هوش مصنوعی", read: (l) => l.ai },
];

const COLUMN_COUNT = 8;

/** Unlimited is `null`; every other number — including `0` — prints as-is. */
function quotaText(value: number | null): string {
  return value === null ? "نامحدود" : formatNumber(value);
}

function LimitsCell({ limits }: { limits: PlanLimits }) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap gap-1">
        {QUOTA_COLUMNS.map((column) => {
          const value = column.read(limits);
          return (
            <span key={column.label} className="flex items-center gap-1">
              <span className="text-xs text-stone-500 dark:text-stone-400">
                {column.label}:
              </span>
              <Badge tone={value === null ? "info" : "neutral"}>
                {quotaText(value)}
              </Badge>
            </span>
          );
        })}
      </div>
      <div className="flex flex-wrap gap-1">
        {FEATURE_COLUMNS.map((column) => {
          const on = column.read(limits);
          return (
            <span key={column.label} className="flex items-center gap-1">
              <span className="text-xs text-stone-500 dark:text-stone-400">
                {column.label}:
              </span>
              <Badge tone={on ? "success" : "neutral"}>
                {on ? "فعال" : "غیرفعال"}
              </Badge>
            </span>
          );
        })}
      </div>
    </div>
  );
}

export default function PlansPage() {
  const { plans, pending, error, fetchPlans } = usePlansStore();
  const [editing, setEditing] = useState<Plan | null>(null);

  useEffect(() => {
    void fetchPlans();
  }, [fetchPlans]);

  const activeCount = plans.filter((plan) => plan.isActive).length;
  const isEmpty = !pending && plans.length === 0 && !error;
  // An in-place update flips `pending` too; only show the loading row while
  // there is genuinely nothing on screen yet.
  const showLoading = pending && plans.length === 0;

  return (
    <>
      <Modal
        isOpen={editing !== null}
        onClose={() => setEditing(null)}
        title="ویرایش پلن"
        maxWidth="max-w-lg"
        canClose={!pending}
      >
        {editing && (
          <EditPlanForm plan={editing} onClose={() => setEditing(null)} />
        )}
      </Modal>

      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <StatCard
            icon={<Layers className="w-5 h-5" />}
            label="تعداد پلن‌ها"
            value={formatNumber(plans.length)}
          />
          <StatCard
            icon={<CheckCircle2 className="w-5 h-5" />}
            label="پلن‌های فعال"
            value={formatNumber(activeCount)}
          />
          <StatCard
            icon={<XCircle className="w-5 h-5" />}
            label="پلن‌های غیرفعال"
            value={formatNumber(plans.length - activeCount)}
          />
        </div>

        <div className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6">
          <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100 mb-4">
            مدیریت پلن‌های اشتراک
          </h2>

          {error && (
            <div
              role="alert"
              className="mb-4 flex flex-col sm:flex-row sm:items-center gap-3 rounded-xl border border-red-200 dark:border-red-500/20 bg-red-50 dark:bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-300"
            >
              <div className="flex items-center gap-2 flex-1">
                <AlertTriangle size={18} className="shrink-0" />
                <span>{error}</span>
              </div>
              <button
                type="button"
                onClick={() => void fetchPlans()}
                className="inline-flex items-center gap-1 self-start sm:self-auto text-sm font-medium text-red-700 dark:text-red-300 hover:underline"
              >
                <RefreshCw size={16} />
                تلاش مجدد
              </button>
            </div>
          )}

          <div className="overflow-x-auto rounded-xl">
            <table className="w-full min-w-[1100px] text-sm text-right">
              <thead className="text-xs uppercase text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-white/10">
                <tr>
                  <th className="px-4 py-3">ترتیب</th>
                  <th className="px-4 py-3">کلید</th>
                  <th className="px-4 py-3">نام</th>
                  <th className="px-4 py-3">توضیحات</th>
                  <th className="px-4 py-3">قیمت ماهانه</th>
                  <th className="px-4 py-3">وضعیت</th>
                  <th className="px-4 py-3">محدودیت‌ها</th>
                  <th className="px-4 py-3 text-center">اکشن</th>
                </tr>
              </thead>
              <tbody>
                {showLoading ? (
                  <tr>
                    <td
                      colSpan={COLUMN_COUNT}
                      className="text-center py-6 text-stone-500 dark:text-stone-400"
                    >
                      در حال دریافت...
                    </td>
                  </tr>
                ) : (
                  <>
                    {plans.map((plan) => (
                      <tr
                        key={plan.id}
                        className="border-b border-stone-100 dark:border-white/5 hover:bg-stone-50 dark:hover:bg-white/5 transition-colors motion-reduce:transition-none"
                      >
                        <td className="px-4 py-3 text-stone-600 dark:text-stone-300">
                          {formatNumber(plan.sortOrder)}
                        </td>
                        <td className="px-4 py-3">
                          <Badge tone="neutral">
                            <span dir="ltr">{plan.key}</span>
                          </Badge>
                        </td>
                        <td className="px-4 py-3 font-medium text-stone-900 dark:text-stone-100">
                          {plan.name}
                        </td>
                        <td className="px-4 py-3 text-stone-600 dark:text-stone-300 max-w-[220px]">
                          {plan.description || "—"}
                        </td>
                        <td className="px-4 py-3 text-stone-600 dark:text-stone-300 whitespace-nowrap">
                          {formatPrice(plan.price)}
                        </td>
                        <td className="px-4 py-3">
                          <Badge tone={activeTone(plan.isActive)}>
                            {plan.isActive ? "فعال" : "غیرفعال"}
                          </Badge>
                        </td>
                        <td className="px-4 py-3">
                          <LimitsCell limits={plan.limits} />
                        </td>
                        <td className="px-4 py-3 text-center">
                          <button
                            type="button"
                            onClick={() => setEditing(plan)}
                            disabled={pending}
                            aria-label={`ویرایش پلن ${plan.name}`}
                            className="p-2 rounded-lg hover:bg-ember-500/10 text-ember-600 dark:text-ember-100 transition motion-reduce:transition-none disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <Edit size={18} />
                          </button>
                        </td>
                      </tr>
                    ))}
                    {isEmpty && (
                      <tr>
                        <td
                          colSpan={COLUMN_COUNT}
                          className="text-center py-6 text-stone-500 dark:text-stone-400"
                        >
                          پلنی یافت نشد
                        </td>
                      </tr>
                    )}
                  </>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </>
  );
}
