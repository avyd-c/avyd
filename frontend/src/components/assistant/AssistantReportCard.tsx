import { ChevronDown, Lightbulb } from "lucide-react";
import { Badge } from "@/components/Badge";
import { Card } from "@/components/Card";
import type { DsTone } from "@/libs/ds";
import type { ReportMetric, AssistantReport } from "@/features/assistant/types";
import {
  displayMetricValue,
  displayReportValue,
  formatPeriodLabel,
  formatReportDateTime,
  reportDataState,
  stockThresholdLimitation,
  truncationSummary,
} from "@/features/assistant/report-view";
import { isGuideReport } from "@/features/assistant/grounding";

/** Delta tones: up is good news, down is not, flat is neutral. */
const METRIC_TONE: Record<NonNullable<ReportMetric["tone"]>, DsTone> = {
  up: "success",
  down: "danger",
  flat: "neutral",
};

function Metric({ metric }: { metric: ReportMetric }) {
  // A path value (`/dashboard/pos`) is Latin content: keep it LTR and let it
  // break instead of stretching the card at the 300px floor.
  const isPath = metric.value.trim().startsWith("/");
  return (
    <div className="min-w-0 rounded-xl bg-stone-100 dark:bg-white/5 p-2.5">
      <p className="text-xs text-stone-500 dark:text-stone-400 break-words">
        {metric.label}
      </p>
      {isPath ? (
        <p
          dir="ltr"
          className="text-base font-bold text-stone-900 dark:text-stone-100 mt-1 break-all text-start"
        >
          {displayMetricValue(metric)}
        </p>
      ) : (
        <p className="text-base font-bold text-stone-900 dark:text-stone-100 mt-1 break-words">
          {displayMetricValue(metric)}
        </p>
      )}
      {metric.delta && (
        <Badge tone={METRIC_TONE[metric.tone ?? "flat"]} className="mt-1">
          {metric.delta}
        </Badge>
      )}
    </div>
  );
}

/**
 * Structured report inside its answer (§3): peer to the answer text, not a
 * box inside a box.
 *
 * Numbers come from `report` — never re-derived from the model's prose:
 * Persian digits, the product currency on money metrics, the Jalali
 * period the tool actually measured, and `generatedAt` labelled as the
 * time the card was prepared (a different fact from the period). Zero,
 * no-data and truncated are three different lines, and the running-out
 * threshold never pretends to size a weekend purchase. Detail rows sit
 * behind «جزئیات گزارش»; a single row is shown inline as a name and a
 * value, which reads better than one full-width bar.
 *
 * Grid widths are container queries because this card renders inside the
 * chat column — never viewport breakpoints.
 *
 * A guide card (`guide`, or a guide-titled report) measured nothing: it is
 * single-column and compact, with no period line, no «جزئیات گزارش» expander
 * and no `generatedAt` line — an old stored «امروز» period is ignored here.
 * Its rows (capability prerequisites/plan rows, doc sources) still render,
 * all of them inline and compact, alongside the footer.
 */
export default function AssistantReportCard({
  report,
  guide,
}: {
  report: AssistantReport;
  guide?: boolean;
}) {
  const isGuide = Boolean(guide) || isGuideReport(report);
  const periodLabel = report.period ? formatPeriodLabel(report.period) : "";
  const generatedAt = formatReportDateTime(report.generatedAt);
  const state = reportDataState(report);
  const limitation = stockThresholdLimitation(report);
  const truncation = truncationSummary(report);
  const rows = report.rows ?? [];
  const singleRow = rows.length === 1 ? rows[0] : undefined;
  // The limitation already says what the stock footer states (§3.2); when
  // both are present the footer would only repeat it, expiring count aside.
  const showFooter =
    report.footer &&
    !(limitation && report.footer.includes("رو به اتمام نیست"));

  return (
    <Card padded={false} className="mt-3 p-3 shadow-sm">
      <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100 break-words">
        {report.title}
      </h2>
      {!isGuide && periodLabel && (
        <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
          بازهٔ گزارش: <bdi>{periodLabel}</bdi>
        </p>
      )}

      {state === "empty" ? (
        <>
          <p className="text-sm text-stone-600 dark:text-stone-300 mt-3">
            برای این بازه داده‌ای پیدا نشد.
          </p>
          {report.footer && (
            <p className="flex items-start gap-2 text-sm text-stone-600 dark:text-stone-300 mt-3 break-words">
              <Lightbulb className="w-4 h-4 shrink-0 mt-0.5 text-ember-600 dark:text-ember-200" />
              <span className="break-words">{report.footer}</span>
            </p>
          )}
        </>
      ) : (
        <>
          {state === "zero" && (
            <p className="text-sm text-stone-600 dark:text-stone-300 mt-3">
              مقدار ثبت‌شده برای این بازه صفر است.
            </p>
          )}

          {report.metrics.length > 0 && (
            <div
              className={
                isGuide
                  ? "grid grid-cols-1 gap-2 mt-3"
                  : "grid grid-cols-1 @sm:grid-cols-2 @md:grid-cols-3 gap-2 mt-3"
              }
            >
              {report.metrics.map((metric, index) => (
                <Metric key={`${metric.label}-${index}`} metric={metric} />
              ))}
            </div>
          )}

          {/* Guide rows render inline, all of them: suppressing the details
              expander must not swallow capability prerequisites/plan rows or
              multi-hit doc sources. Business keeps the single-row shortcut. */}
          {isGuide && rows.length > 0 && (
            <ul className="space-y-1.5 mt-3">
              {rows.map((row, index) => {
                const label = row.label.trim();
                const isPathLabel =
                  label.startsWith("/") || label.includes("/dashboard/");
                return (
                  <li
                    key={`${row.label}-${index}`}
                    className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1"
                  >
                    {isPathLabel ? (
                      <span
                        dir="ltr"
                        className="min-w-0 text-sm font-medium text-stone-700 dark:text-stone-300 break-all text-start"
                      >
                        {row.label}
                      </span>
                    ) : (
                      <span className="min-w-0 text-sm font-medium text-stone-700 dark:text-stone-300 break-words">
                        {row.label}
                      </span>
                    )}
                    <span className="text-sm text-stone-600 dark:text-stone-300 break-words">
                      {displayReportValue(row.value)}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}

          {!isGuide && singleRow && (
            <p className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-sm mt-3">
              <span className="min-w-0 break-words text-stone-700 dark:text-stone-200">
                {singleRow.label}
              </span>
              <span className="font-semibold text-stone-900 dark:text-stone-100">
                {displayReportValue(singleRow.value)}
              </span>
            </p>
          )}

          {limitation && (
            <p className="text-sm text-stone-700 dark:text-stone-200 mt-3 break-words">
              {limitation}
            </p>
          )}

          {showFooter && (
            <p className="flex items-start gap-2 text-sm text-stone-600 dark:text-stone-300 mt-3 break-words">
              <Lightbulb className="w-4 h-4 shrink-0 mt-0.5 text-ember-600 dark:text-ember-200" />
              <span className="break-words">{report.footer}</span>
            </p>
          )}
        </>
      )}

      {!isGuide && (rows.length > 1 || truncation || generatedAt) && (
        <details className="group mt-3 rounded-xl border border-stone-200 dark:border-white/10">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 px-3 text-sm font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-white/5 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ember-500 rounded-xl transition-colors motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
            <ChevronDown className="w-4 h-4 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
            جزئیات گزارش
          </summary>

          <div className="px-3 pb-3 space-y-3">
            {rows.length > 1 && (
              <ul className="space-y-2">
                {rows.map((row, index) => (
                  <li key={`${row.label}-${index}`}>
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm text-stone-600 dark:text-stone-300">
                      <span className="min-w-0 break-words">{row.label}</span>
                      <span className="text-stone-500 dark:text-stone-400">
                        {displayReportValue(row.value)}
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

            {generatedAt && (
              <p className="text-xs text-stone-500 dark:text-stone-400">
                زمان تهیهٔ گزارش: <bdi>{generatedAt}</bdi>
              </p>
            )}
            {truncation && (
              <p className="text-xs text-stone-600 dark:text-stone-300">
                {truncation}
              </p>
            )}
          </div>
        </details>
      )}
    </Card>
  );
}
