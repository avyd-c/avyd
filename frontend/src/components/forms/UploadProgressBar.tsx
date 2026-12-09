"use client";
import type { UploadProgress } from "@/libs/upload-progress";
import { Loader2 } from "lucide-react";

interface UploadProgressBarProps {
  /**
   * `null` renders nothing, so the form can keep a single `useState<UploadProgress
   * | null>(null)` and pass it straight through: the bar exists exactly while a
   * request is on the wire.
   */
  progress: UploadProgress | null;
  /**
   * Post-100% server phase (sharp/resize/store). Takes precedence over the
   * byte readout: after the bytes land the request is still in-flight, so the
   * bar stays full and the label switches from uploading to processing.
   * Defaults to true when `progress.percent === 100`.
   */
  processing?: boolean;
}

/** Persian digits + grouping, so 1_204_881 reads as «۱٬۲۰۴٬۸۸۱». */
const fa = (value: number) => value.toLocaleString("fa-IR");

const UNITS = ["بایت", "کیلوبایت", "مگابایت"];

/**
 * A byte count in the largest unit that still leaves a number above 1, so the
 * line reads «۱٫۲ مگابایت» rather than a five-digit byte count nobody parses.
 * Bytes are grouped; bigger units keep one decimal.
 */
function formatBytes(bytes: number): string {
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return unit === 0
    ? `${fa(Math.round(value))} ${UNITS[unit]}`
    : `${value.toLocaleString("fa-IR", { maximumFractionDigits: 1 })} ${UNITS[unit]}`;
}

/**
 * Real upload progress for a multipart request, fed by axios'
 * `onUploadProgress`. Purely presentational: no Redux, no fetch, no state of its
 * own — the owning form owns the `UploadProgress | null`.
 *
 * Track + fill follow the OTP progress idiom in `src/app/login/page.tsx`.
 */
export function UploadProgressBar({
  progress,
  processing = false,
}: UploadProgressBarProps) {
  const isProcessing =
    processing || (progress !== null && progress.percent === 100);
  if (!progress && !isProcessing) return null;

  if (isProcessing) {
    return (
      <div className="space-y-1">
        <div
          role="progressbar"
          aria-label="پردازش آپلود"
          aria-valuenow={100}
          aria-valuemin={0}
          aria-valuemax={100}
          className="w-full h-2 bg-neutral-200 dark:bg-neutral-700 rounded-full overflow-hidden"
        >
          <div
            className="h-full bg-ember-500 rounded-full transition-all duration-1000 motion-reduce:transition-none"
            style={{ width: "100%" }}
          />
        </div>
        <p
          role="status"
          aria-live="polite"
          className="text-xs text-gray-500 dark:text-gray-400 flex items-center gap-1"
        >
          <Loader2 className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none shrink-0" />
          در حال پردازش...
        </p>
      </div>
    );
  }

  // `total === 0` means the browser will not tell us the body length, so a
  // ratio would be a made-up number. Show a dash and let the bar sit empty
  // rather than claim a percentage that was never measured.
  if (!progress) return null;
  const percentLabel =
    progress.total > 0 ? `${fa(progress.percent)}٪` : "—";
  const loadedLabel = formatBytes(progress.loaded);
  const totalLabel = progress.total > 0 ? formatBytes(progress.total) : "—";

  return (
    <div className="space-y-1">
      <div
        role="progressbar"
        aria-label="پیشرفت آپلود تصاویر"
        aria-valuenow={progress.percent}
        aria-valuemin={0}
        aria-valuemax={100}
        className="w-full h-2 bg-neutral-200 dark:bg-neutral-700 rounded-full overflow-hidden"
      >
        <div
          className="h-full bg-ember-500 rounded-full transition-all duration-1000 motion-reduce:transition-none"
          style={{ width: `${progress.percent}%` }}
        />
      </div>
      <p className="text-xs text-gray-500 dark:text-gray-400">
        در حال آپلود… {percentLabel} ({loadedLabel} از {totalLabel})
      </p>
    </div>
  );
}
