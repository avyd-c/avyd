import { Lightbulb } from "lucide-react";
import { Badge } from "@/components/Badge";
import { Card } from "@/components/Card";
import type { DsTone } from "@/libs/ds";
import type { ReportMetric, AssistantReport } from "@/features/assistant/types";

/** Delta tones: up is good news, down is not, flat is neutral. */
const METRIC_TONE: Record<NonNullable<ReportMetric["tone"]>, DsTone> = {
  up: "success",
  down: "danger",
  flat: "neutral",
};

function Metric({ metric }: { metric: ReportMetric }) {
  return (
    <div className="min-w-0 rounded-xl bg-stone-100 dark:bg-white/5 p-2.5">
      <p className="text-xs text-stone-500 dark:text-stone-400 break-words">
        {metric.label}
      </p>
      <p className="text-sm @md:text-base font-bold text-stone-900 dark:text-stone-100 mt-1 break-words">
        {metric.value}
      </p>
      {metric.delta && (
        <Badge tone={METRIC_TONE[metric.tone ?? "flat"]} className="mt-1">
          {metric.delta}
        </Badge>
      )}
    </div>
  );
}

/**
 * Structured report the assistant renders inside its answer.
 *
 * Grid widths are container queries because this card renders inside the chat
 * column: one metric per row on a phone, two when there is room, three on a
 * desktop column — never two at 300px, which is the width with nothing to hide.
 */
/** The card's computation instant in Persian, or `undefined` when unknown. */
function formatGeneratedAt(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return undefined;
  return new Intl.DateTimeFormat("fa-IR", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Tehran",
  }).format(new Date(timestamp));
}

export default function AssistantReportCard({
  report,
}: {
  report: AssistantReport;
}) {
  const generatedAt = formatGeneratedAt(report.generatedAt);
  return (
    <Card className="mt-2 p-2.5 @md:p-3 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <h2 className="text-sm font-semibold text-stone-900 dark:text-stone-100 break-words">
          {report.title}
        </h2>
        <span className="text-xs text-stone-500 dark:text-stone-400 whitespace-nowrap">
          {report.period}
        </span>
      </div>

      <div className="grid grid-cols-1 @sm:grid-cols-2 @md:grid-cols-3 gap-2 mt-3">
        {report.metrics.map((metric, index) => (
          <Metric key={`${metric.label}-${index}`} metric={metric} />
        ))}
      </div>

      {report.rows && report.rows.length > 0 && (
        <ul className="space-y-2 mt-3">
          {report.rows.map((row, index) => (
            <li key={`${row.label}-${index}`}>
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-stone-600 dark:text-stone-300">
                <span className="min-w-0 break-words">{row.label}</span>
                <span className="text-stone-500 dark:text-stone-400">
                  {row.value}
                </span>
              </div>
              <div className="w-full h-1.5 bg-stone-200 dark:bg-white/10 rounded-full mt-1.5 overflow-hidden">
                <div
                  className="h-full bg-ember-500 dark:bg-ember-600 rounded-full"
                  style={{ width: `${Math.min(Math.max(row.share, 0), 100)}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}

      {(generatedAt || report.truncated) && (
        <p className="text-xs text-stone-500 dark:text-stone-400 mt-2">
          {generatedAt ? `تهیه‌شده در ${generatedAt}` : ""}
          {report.truncated
            ? `${generatedAt ? " · " : ""}نمایش ناقص؛ همهٔ داده‌ها نشان داده نشده‌اند`
            : ""}
        </p>
      )}

      {report.footer && (
        <p className="flex items-start gap-2 text-xs text-stone-600 dark:text-stone-300 bg-ember-50 dark:bg-ember-500/10 rounded-xl p-2.5 mt-3">
          <Lightbulb className="w-4 h-4 shrink-0 mt-0.5 text-ember-600 dark:text-ember-200" />
          <span className="break-words">{report.footer}</span>
        </p>
      )}
    </Card>
  );
}
