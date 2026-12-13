import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  AlertTriangle,
  Eye,
  Filter,
  RefreshCw,
  RotateCcw,
  ScrollText,
  ShieldAlert,
} from "lucide-react";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import Pagination from "@/components/Pagination";
import AuditDetailModal from "@/components/audit/AuditDetailModal";
import { InputField } from "@/components/forms/fields/InputField";
import { SelectInput } from "@/components/forms/fields/SelectField";
import {
  AUDIT_ACTION_ALL,
  AUDIT_ACTIONS,
  actionLabel,
  formatAuditDate,
  targetLabel,
  type AuditLog,
} from "@/libs/audit";
import { formatNumber } from "@/libs/format";
import {
  auditFilterSchema,
  type AuditFilterInput,
  type AuditFilterValues,
} from "@/schemas/audit";
import { useAuditStore } from "@/stores/audit-store";

const PAGE_SIZE = 20;

const EMPTY_FILTERS: AuditFilterValues = {
  action: AUDIT_ACTION_ALL,
  actorId: "",
  ownerId: "",
};

const ACTION_OPTIONS = [
  { value: AUDIT_ACTION_ALL, label: "همه اقدام‌ها" },
  ...AUDIT_ACTIONS.map((code) => ({ value: code, label: actionLabel(code) })),
];

/**
 * Admin audit-log viewer (#207) for `GET /audit`, the reference list-page
 * pattern of `UsersPage.tsx`: fetch in an effect, the store holds the list and
 * `pending`, Persian empty-state row, `Pagination` prev/next. Filters are the
 * three the DTO declares (`action`, `actorId`, `ownerId`); the form validates
 * the two UUIDs before they reach the strict backend whitelist.
 */
export default function AuditPage() {
  const { logs, total, totalPages, pending, error, status, fetchAuditLogs } =
    useAuditStore();
  const [page, setPage] = useState(1);
  const [applied, setApplied] = useState<AuditFilterValues>(EMPTY_FILTERS);
  const [selected, setSelected] = useState<AuditLog | null>(null);

  const form = useForm<AuditFilterInput, unknown, AuditFilterValues>({
    resolver: zodResolver(auditFilterSchema),
    defaultValues: EMPTY_FILTERS,
    mode: "onSubmit",
  });

  useEffect(() => {
    void fetchAuditLogs({ ...applied, page, limit: PAGE_SIZE });
  }, [applied, page, fetchAuditLogs]);

  const reload = () => {
    void fetchAuditLogs({ ...applied, page, limit: PAGE_SIZE });
  };

  const onSubmit = (values: AuditFilterValues) => {
    setApplied(values);
    setPage(1);
  };

  const resetFilters = () => {
    form.reset({ ...EMPTY_FILTERS });
    setApplied(EMPTY_FILTERS);
    setPage(1);
  };

  const forbidden = status === 403;
  const isEmpty = !pending && logs.length === 0 && !error;

  return (
    <>
      <AuditDetailModal log={selected} onClose={() => setSelected(null)} />

      <div className="space-y-4">
        <Card>
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-2">
              <ScrollText className="h-5 w-5 shrink-0 text-ember-500 dark:text-ember-100" />
              <h2 className="truncate text-lg font-bold text-stone-900 dark:text-stone-100">
                لاگ حسابرسی
              </h2>
              <span className="whitespace-nowrap text-xs text-stone-500 dark:text-stone-400">
                {formatNumber(total)} رویداد
              </span>
            </div>
            <button
              type="button"
              onClick={reload}
              disabled={pending}
              className="inline-flex items-center gap-1 self-start rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-stone-700 transition hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none sm:self-auto dark:border-white/10 dark:bg-night-800 dark:text-stone-200 dark:hover:bg-white/5"
            >
              <RefreshCw size={16} />
              به‌روزرسانی
            </button>
          </div>

          <form
            onSubmit={form.handleSubmit(onSubmit)}
            className="mb-4 flex flex-wrap items-end gap-2"
          >
            <div className="w-full sm:w-48">
              <SelectInput
                control={form.control}
                name="action"
                id="audit-action-filter"
                label="اقدام"
                options={ACTION_OPTIONS}
              />
            </div>
            <div className="w-full sm:w-56">
              <InputField
                control={form.control}
                name="actorId"
                id="audit-actor-filter"
                label="شناسه عامل"
                requirement="optional"
                dir="ltr"
                placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
              />
            </div>
            <div className="w-full sm:w-56">
              <InputField
                control={form.control}
                name="ownerId"
                id="audit-owner-filter"
                label="شناسه کسب‌وکار"
                requirement="optional"
                dir="ltr"
                placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" size="sm" className="gap-1">
                <Filter size={16} />
                اعمال فیلتر
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1"
                onClick={resetFilters}
              >
                <RotateCcw size={16} />
                پاک‌سازی
              </Button>
            </div>
          </form>

          {forbidden ? (
            <div
              role="alert"
              className="mb-4 flex flex-col items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-6 text-center text-sm text-amber-800 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300"
            >
              <ShieldAlert size={28} className="shrink-0" />
              <p className="font-medium">دسترسی به لاگ حسابرسی ندارید.</p>
              <p className="text-xs">
                این بخش فقط برای ادمین‌های سیستم است.
              </p>
            </div>
          ) : (
            error && (
              <div
                role="alert"
                className="mb-4 flex flex-col gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 sm:flex-row sm:items-center dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-300"
              >
                <div className="flex flex-1 items-center gap-2">
                  <AlertTriangle size={18} className="shrink-0" />
                  <span>{error}</span>
                </div>
                <button
                  type="button"
                  onClick={reload}
                  className="inline-flex items-center gap-1 self-start text-sm font-medium text-red-700 hover:underline sm:self-auto dark:text-red-300"
                >
                  <RefreshCw size={16} />
                  تلاش مجدد
                </button>
              </div>
            )
          )}

          {!forbidden && (
            <div className="overflow-x-auto rounded-xl">
              <table className="w-full min-w-[820px] text-right text-sm">
                <thead className="border-b border-stone-200 text-xs uppercase text-stone-500 dark:border-white/10 dark:text-stone-400">
                  <tr>
                    <th className="px-4 py-3">زمان</th>
                    <th className="px-4 py-3">اقدام</th>
                    <th className="px-4 py-3">هدف</th>
                    <th className="px-4 py-3">عامل</th>
                    <th className="px-4 py-3">کسب‌وکار</th>
                    <th className="px-4 py-3 text-center">جزئیات</th>
                  </tr>
                </thead>
                <tbody>
                  {pending ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="py-6 text-center text-stone-500 dark:text-stone-400"
                      >
                        در حال دریافت...
                      </td>
                    </tr>
                  ) : (
                    <>
                      {logs.map((row) => (
                        <tr
                          key={row.id}
                          className="border-b border-stone-100 transition-colors hover:bg-stone-50 motion-reduce:transition-none dark:border-white/5 dark:hover:bg-white/5"
                        >
                          <td className="whitespace-nowrap px-4 py-3 text-xs text-stone-600 dark:text-stone-300">
                            {formatAuditDate(row.createdAt)}
                          </td>
                          <td className="px-4 py-3">
                            <Badge tone="info">{actionLabel(row.action)}</Badge>
                            <code
                              dir="ltr"
                              className="mt-1 block text-[11px] text-stone-500 dark:text-stone-400"
                            >
                              {row.action}
                            </code>
                          </td>
                          <td className="px-4 py-3 text-stone-600 dark:text-stone-300">
                            <span className="block">
                              {targetLabel(row.targetType)}
                            </span>
                            <code
                              dir="ltr"
                              className="block max-w-[10rem] truncate text-[11px] text-stone-500 dark:text-stone-400"
                            >
                              {row.targetId}
                            </code>
                          </td>
                          <td className="px-4 py-3 text-stone-600 dark:text-stone-300">
                            <code
                              dir="ltr"
                              className="block max-w-[10rem] truncate text-[11px]"
                            >
                              {row.actorId || "—"}
                            </code>
                          </td>
                          <td className="px-4 py-3 text-stone-600 dark:text-stone-300">
                            <code
                              dir="ltr"
                              className="block max-w-[10rem] truncate text-[11px]"
                            >
                              {row.ownerId || "—"}
                            </code>
                          </td>
                          <td className="px-4 py-3 text-center">
                            <button
                              type="button"
                              onClick={() => setSelected(row)}
                              aria-label="مشاهده جزئیات"
                              className="rounded-lg p-2 text-ember-600 transition hover:bg-ember-500/10 motion-reduce:transition-none dark:text-ember-100"
                            >
                              <Eye size={18} />
                            </button>
                          </td>
                        </tr>
                      ))}
                      {isEmpty && (
                        <tr>
                          <td
                            colSpan={6}
                            className="py-6 text-center text-stone-500 dark:text-stone-400"
                          >
                            رویدادی برای نمایش پیدا نشد
                          </td>
                        </tr>
                      )}
                    </>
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
