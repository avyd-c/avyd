import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { Button } from "@/components/Button";
import {
  PERMISSION_DENIED_FALLBACK,
  STALE_NOTICE,
  isPermissionDenied,
  permissionDeniedMessage,
} from "@/features/dashboard/load-state";

interface ErrorStateProps {
  message: string;
  onRetry: () => void;
  retryLabel?: string;
  /** Tighter spacing for a table row / modal body. */
  compact?: boolean;
  /**
   * The raw failure behind `message`. A 403 renders the permission-denied
   * block instead of a retry, because retrying cannot grant a capability.
   */
  error?: unknown;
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
  error,
}: ErrorStateProps) {
  if (isPermissionDenied(error)) {
    return (
      <PermissionDeniedState
        message={permissionDeniedMessage(error)}
        compact={compact}
      />
    );
  }

  return (
    <div className={`text-center ${compact ? "py-4" : "py-10"} space-y-3`}>
      <p className="text-sm text-red-600 dark:text-red-400">{message}</p>
      <Button type="button" size="sm" variant="outline" onClick={onRetry}>
        {retryLabel}
      </Button>
    </div>
  );
}

interface PermissionDeniedStateProps {
  message?: string;
  /** Tighter spacing for a table row / modal body. */
  compact?: boolean;
}

/**
 * The 403 branch shared by every dashboard error surface (#259): the
 * server's Persian refusal message (or the shared fallback), a plain
 * explanation, and a way out instead of a retry that can only fail again.
 * `window.history.back()` is read on click, never during render, so this
 * stays safe in the server pass of a client page.
 */
export function PermissionDeniedState({
  message = PERMISSION_DENIED_FALLBACK,
  compact = false,
}: PermissionDeniedStateProps) {
  return (
    <div
      role="alert"
      className={`mx-auto max-w-md text-center ${compact ? "py-4" : "py-10"} space-y-3`}
    >
      <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
        <ShieldAlert size={22} aria-hidden="true" />
      </div>
      <p className="text-sm font-medium text-stone-800 dark:text-stone-100">
        {message}
      </p>
      <p className="text-xs text-stone-500 dark:text-stone-400">
        دسترسی این بخش برای شما فعال نیست. اگر به آن نیاز دارید، از مالک کسب‌وکار
        بخواهید دسترسی مربوطه را در بخش کارمندان فعال کند.
      </p>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Link
          href="/dashboard"
          className="inline-flex items-center justify-center rounded-xl font-medium transition-all motion-reduce:transition-none active:scale-[0.97] motion-reduce:active:scale-100 focus:outline-none focus:ring-2 focus:ring-ember-500/50 cursor-pointer px-4 py-1.5 text-sm bg-ember-500 text-white hover:bg-ember-600"
        >
          بازگشت به داشبورد
        </Link>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => window.history.back()}
        >
          بازگشت
        </Button>
      </div>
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
