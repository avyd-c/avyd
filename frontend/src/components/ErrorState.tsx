import { Button } from "@/components/Button";
import { STALE_NOTICE } from "@/features/dashboard/load-state";

interface ErrorStateProps {
  message: string;
  onRetry: () => void;
  retryLabel?: string;
  /** Tighter spacing for a table row / modal body. */
  compact?: boolean;
}

/**
 * Shared failed-fetch block: a Persian message plus a retry. Used instead of
 * the empty-state copy whenever `classifyLoad` says `error`.
 */
export function ErrorState({
  message,
  onRetry,
  retryLabel = "تلاش مجدد",
  compact = false,
}: ErrorStateProps) {
  return (
    <div className={`text-center ${compact ? "py-4" : "py-10"} space-y-3`}>
      <p className="text-sm text-red-600 dark:text-red-400">{message}</p>
      <Button type="button" size="sm" variant="outline" onClick={onRetry}>
        {retryLabel}
      </Button>
    </div>
  );
}

interface StaleNoticeProps {
  onRetry?: () => void;
  message?: string;
}

/**
 * Warning strip for a failed refresh that kept the previous rows on screen
 * (`classifyLoad` → `stale`). The data stays visible; only this says it may
 * be out of date.
 */
export function StaleNotice({ onRetry, message = STALE_NOTICE }: StaleNoticeProps) {
  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:border-amber-400/30 dark:bg-amber-500/15 dark:text-amber-300"
    >
      <span className="min-w-0">{message}</span>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="shrink-0 font-medium underline-offset-4 hover:underline transition-colors motion-reduce:transition-none cursor-pointer"
        >
          تلاش مجدد
        </button>
      )}
    </div>
  );
}
