"use client";

import { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  RefreshCw,
  Trash2,
  Wifi,
  WifiOff,
} from "lucide-react";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import ConfirmDialog from "@/components/ConfirmDialog";
import { cn } from "@/libs/utils";
import { formatNumber, formatPrice } from "@/libs/price";
import { formatFaDateTime } from "@/features/order/constants";
import { useOfflineReplay } from "@/features/order/use-offline-replay";
import type {
  ReplayEntryState,
  ReplayEntryView,
} from "@/features/order/offline-replay";
import type { DsTone } from "@/libs/ds";

/**
 * The offline order queue, as the cashier sees it (#291, slice C of #212):
 * connection state, queued count, per-entry status, a retry for what failed
 * and the resolution step for a conflict. Mounted on the POS and the orders
 * board; the replay itself is `useOfflineReplay`.
 */

interface OfflineQueueBannerProps {
  /** Bumped after the caller writes the queue itself (e.g. a POS enqueue). */
  refreshToken?: number;
  /** A replay created an order: the board should reload. */
  onReplayed?: () => void;
  className?: string;
}

/** Status word → badge tone. Domain map, kept at the call site. */
const STATE_TONE: Record<ReplayEntryState, DsTone> = {
  queued: "info",
  sending: "info",
  synced: "success",
  failed: "danger",
  blocked: "warning",
};

export default function OfflineQueueBanner({
  refreshToken,
  onReplayed,
  className,
}: OfflineQueueBannerProps) {
  const replay = useOfflineReplay({ refreshToken, onReplayed });
  const {
    online,
    views,
    pendingCount,
    replaying,
    needsAuth,
    flush,
    retry,
    discard,
  } = replay;

  // Online with nothing in the queue: there is nothing to say.
  if (online && views.length === 0) return null;

  const hasPending = pendingCount > 0;
  const allSynced =
    views.length > 0 && views.every((view) => view.state === "synced");

  return (
    <section
      role="status"
      aria-live="polite"
      className={cn(
        "rounded-2xl border p-4 shadow-sm space-y-3",
        allSynced
          ? "border-green-500/30 bg-green-500/10 dark:border-green-400/30 dark:bg-green-500/15"
          : "border-amber-500/30 bg-amber-500/10 dark:border-amber-400/30 dark:bg-amber-500/15",
        className
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {online ? (
            <Wifi
              size={18}
              aria-hidden="true"
              className="shrink-0 text-amber-700 dark:text-amber-300"
            />
          ) : (
            <WifiOff
              size={18}
              aria-hidden="true"
              className="shrink-0 text-amber-700 dark:text-amber-300"
            />
          )}
          <p className="truncate text-sm font-semibold text-stone-900 dark:text-stone-100">
            {online ? "ارسال سفارش‌های در صف" : "آفلاین هستید"}
          </p>
          {hasPending && (
            <Badge tone="warning">
              {formatNumber(pendingCount)} سفارش در صف
            </Badge>
          )}
          {needsAuth && <Badge tone="danger">ورود دوباره لازم است</Badge>}
        </div>

        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={flush}
          disabled={!online || replaying || !hasPending}
          className="shrink-0 disabled:cursor-not-allowed"
        >
          {replaying ? (
            <Loader2
              size={14}
              aria-hidden="true"
              className="animate-spin motion-reduce:animate-none"
            />
          ) : (
            <RefreshCw size={14} aria-hidden="true" />
          )}
          <span className="ms-1">
            {replaying ? "در حال ارسال..." : "ارسال حالا"}
          </span>
        </Button>
      </div>

      <p className="text-xs text-stone-600 dark:text-stone-300">
        {online
          ? "سفارش‌های ذخیره‌شده روی این دستگاه به ترتیب ارسال می‌شوند؛ می‌توانید صبر کنید یا همین حالا ارسال را امتحان کنید."
          : "سفارش‌های ثبت‌شده در همین دستگاه ذخیره می‌شوند و با برقراری اتصال خودکار ارسال می‌شوند."}
      </p>

      {views.length > 0 && (
        <ul className="space-y-2">
          {views.map((view) => (
            <QueueEntryRow
              key={view.key}
              view={view}
              busy={replaying}
              onRetry={retry}
              onDiscard={discard}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

interface QueueEntryRowProps {
  view: ReplayEntryView;
  busy: boolean;
  onRetry: (key: string) => void;
  onDiscard: (key: string) => void;
}

/** One queued order: status, what failed and the actions that resolve it. */
function QueueEntryRow({
  view,
  busy,
  onRetry,
  onDiscard,
}: QueueEntryRowProps) {
  // Deleting an unsent order is irreversible, so it goes through the shared
  // confirm dialog. Synced history is not an order any more: one click.
  const [confirmOpen, setConfirmOpen] = useState(false);

  const requestDiscard = () => {
    if (view.state === "synced") {
      onDiscard(view.key);
      return;
    }
    setConfirmOpen(true);
  };

  const stateIcon =
    view.state === "sending" ? (
      <Loader2
        size={12}
        aria-hidden="true"
        className="animate-spin motion-reduce:animate-none"
      />
    ) : view.state === "synced" ? (
      <CheckCircle2 size={12} aria-hidden="true" />
    ) : view.state === "failed" || view.state === "blocked" ? (
      <AlertTriangle size={12} aria-hidden="true" />
    ) : (
      <Clock size={12} aria-hidden="true" />
    );

  return (
    <li className="rounded-xl border border-stone-200 bg-white/70 p-3 dark:border-white/10 dark:bg-white/5">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={STATE_TONE[view.state]}>
          {stateIcon}
          {view.label}
        </Badge>
        <span className="text-xs text-stone-600 dark:text-stone-300">
          {formatNumber(view.itemCount)} آیتم
          {view.customerName ? ` · ${view.customerName}` : ""}
        </span>
        <span className="text-xs text-stone-500 dark:text-stone-400">
          {formatFaDateTime(view.createdAt)}
        </span>

        {!view.needsResolution && (
          <div className="ms-auto flex items-center gap-1">
            {view.canRetry && (
              <button
                type="button"
                onClick={() => onRetry(view.key)}
                disabled={busy}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-ember-700 hover:bg-ember-500/10 dark:text-ember-200 transition-colors motion-reduce:transition-none disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                <RefreshCw size={14} aria-hidden="true" />
                تلاش مجدد
              </button>
            )}
            {view.canDiscard && (
              <button
                type="button"
                onClick={requestDiscard}
                disabled={busy}
                aria-label="حذف از صف"
                title="حذف از صف"
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-500/10 dark:text-red-400 transition-colors motion-reduce:transition-none disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                <Trash2 size={14} aria-hidden="true" />
                حذف
              </button>
            )}
          </div>
        )}
      </div>

      {(view.hint || view.lastError) && (
        <div className="mt-1.5 text-xs text-stone-600 dark:text-stone-300">
          {view.hint && <p>{view.hint}</p>}
          {view.lastError && view.lastError !== view.hint && (
            <p className="mt-0.5 text-[11px] text-stone-500 dark:text-stone-400">
              {view.lastError}
            </p>
          )}
        </div>
      )}

      {view.needsResolution && (
        <div className="mt-2 space-y-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 dark:border-amber-400/30 dark:bg-amber-500/15">
          {view.conflict === "price-conflict" && view.priceChange && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {view.priceChange.from !== undefined && (
                <span className="rounded-full bg-white/70 px-2 py-0.5 text-stone-600 dark:bg-white/10 dark:text-stone-300">
                  قیمت قبلی:{" "}
                  <span className="font-semibold text-stone-900 dark:text-stone-100">
                    {formatPrice(view.priceChange.from)}
                  </span>
                </span>
              )}
              {view.priceChange.to !== undefined && (
                <span className="rounded-full bg-green-500/10 px-2 py-0.5 text-green-800 dark:bg-green-500/15 dark:text-green-300">
                  قیمت روز:{" "}
                  <span className="font-semibold">
                    {formatPrice(view.priceChange.to)}
                  </span>
                </span>
              )}
            </div>
          )}
          <p className="text-[11px] text-stone-600 dark:text-stone-300">
            مبلغ نهایی سفارش را سرور با قیمت روز محاسبه می‌کند؛ ارسال دوباره
            همان مبلغ را دوباره ثبت نمی‌کند.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              onClick={() => onRetry(view.key)}
              disabled={busy || !view.canRetry}
            >
              {view.conflict === "price-conflict"
                ? "ارسال با قیمت روز"
                : "تلاش مجدد"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={requestDiscard}
              disabled={busy}
            >
              حذف سفارش
            </Button>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={confirmOpen}
        title="حذف سفارش از صف؟"
        description="این سفارش هنوز به سرور ارسال نشده است؛ با حذف از صف از بین می‌رود و قابل بازگردانی نیست."
        confirmText="حذف سفارش"
        cancelText="انصراف"
        onConfirm={() => {
          onDiscard(view.key);
          setConfirmOpen(false);
        }}
        onCancel={() => setConfirmOpen(false)}
      />
    </li>
  );
}
