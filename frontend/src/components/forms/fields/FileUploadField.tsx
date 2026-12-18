"use client";
import { Control, Controller, useWatch } from "react-hook-form";
import {
  ForwardRefExoticComponent,
  RefAttributes,
  useRef,
  useState,
  useEffect,
} from "react";
import { LucideProps, ImagePlus, Images, X, Loader2 } from "lucide-react";
import Image from "next/image";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import {
  MAX_IMAGE_SIZE_MB,
  validateImageFile,
} from "@/libs/image-validation";
import { getUploadUrl } from "@/libs/menu-image";
import { cn } from "@/libs/utils";
import type { UploadProgress } from "@/libs/upload-progress";
import { useUploadProgress } from "@/libs/upload-progress";
import { UploadProgressBar } from "../UploadProgressBar";
import { GalleryPickerDialog } from "./GalleryPickerDialog";

interface FileUploadFieldProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  control: Control<any>;
  name: string;
  label?: string;
  accept?: string;
  Icon?: ForwardRefExoticComponent<
    Omit<LucideProps, "ref"> & RefAttributes<SVGSVGElement>
  >;
  maxSizeMB?: number;
  existingUrl?: string;
  /**
   * Marks the field as required (red asterisk) or optional (muted "(اختیاری)"),
   * the same vocabulary `InputField` uses. Omit for no marker — which is what
   * an edit form's "keep the current image" field wants.
   */
  requirement?: "required" | "optional";
  /**
   * Byte-level progress of the in-flight multipart request. When omitted the
   * field falls back to the global `upload-progress` store (wired by the
   * menu/user thunks), so every form gets a bar without wiring one by hand.
   * Pass `null` explicitly to force idle. Forms with per-request progress
   * (item create/update via `onProgress`) pass their local state here.
   */
  progress?: UploadProgress | null;
  /**
   * Post-100% server phase. Defaults to `progress.percent === 100`: the bytes
   * have landed but the response has not, so the label switches to processing.
   */
  processing?: boolean;
  /**
   * Abort hook for an in-flight upload. When provided, the clear (X) affordance
   * stays visible and clickable while `busy` (upload in progress) so the user
   * can cancel the request; `removeFile` also invokes it before clearing the
   * field. Forms wire it to an `AbortController` whose `signal` travels with
   * the item thunk.
   */
  onCancel?: () => void;
  /**
   * Gallery pick (#118). When true, a secondary "انتخاب از گالری" button opens
   * the media library picker and the chosen asset's stored path becomes the
   * field value — no re-upload. Opt-in: only the item image fields use it, so
   * every other upload field keeps its single upload affordance.
   */
  allowGallery?: boolean;
}

export function FileUploadField({
  control,
  name,
  label,
  accept = "image/jpeg,image/png,image/webp",
  Icon = ImagePlus,
  maxSizeMB = MAX_IMAGE_SIZE_MB,
  existingUrl,
  requirement,
  progress: progressProp,
  processing: processingProp,
  onCancel,
  allowGallery = false,
}: FileUploadFieldProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const reduceMotion = useReducedMotion();
  const globalProgress = useUploadProgress();

  // Explicit `null` means idle — do not fall through to the global store.
  // `undefined` (prop omitted) means "use whatever the global store says",
  // so forms without per-request wiring still show a bar.
  const isGlobalIdle =
    globalProgress.loaded === 0 &&
    globalProgress.total === 0 &&
    globalProgress.percent === 0;
  const progress =
    progressProp !== undefined ? progressProp : isGlobalIdle ? null : globalProgress;
  const isProcessing =
    processingProp ?? (progress !== null && progress.percent === 100);
  const busy = checking || progress !== null || isProcessing;

  const value = useWatch({ control, name });

  useEffect(() => {
    if (value instanceof File) {
      const objectUrl = URL.createObjectURL(value);
      setPreview(objectUrl);
      return () => URL.revokeObjectURL(objectUrl);
    } else if (typeof value === "string" && value !== "") {
      // A stored path (`./uploads/...`) has to go through the URL builder:
      // previewing the raw path would resolve it against the current route
      // (`/dashboard/menus/uploads/...`) and 404.
      setPreview(getUploadUrl(value));
    } else {
      setPreview(null);
    }
  }, [value]);

  return (
    <Controller
      name={name}
      control={control}
      render={({ field, fieldState }) => {
        const handleFileChange = async (
          e: React.ChangeEvent<HTMLInputElement>
        ) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          setLocalError(null);
          setChecking(true);
          const problem = await validateImageFile(file, { maxSizeMB });
          setChecking(false);
          if (problem) {
            setLocalError(problem.message);
            return;
          }
          field.onChange(file);
        };

        const removeFile = () => {
          onCancel?.();
          field.onChange(undefined);
          setPreview(null);
          setLocalError(null);
          if (fileInputRef.current) fileInputRef.current.value = "";
        };

        const error = localError ?? fieldState.error?.message;
        const shownPreview = preview || existingUrl;
        // One flag drives both the control and the end padding it needs, so
        // the two can never drift apart.
        const showRemove = Boolean(field.value) && (!busy || Boolean(onCancel));

        return (
          <div className="flex flex-col space-y-2">
            {label && (
              <label className="text-sm font-medium text-stone-700 dark:text-stone-300">
                {label}
                {requirement === "required" && (
                  <span className="text-red-500" aria-hidden="true">
                    {" "}
                    *
                  </span>
                )}
                {requirement === "optional" && (
                  <span className="text-xs font-normal text-stone-500 dark:text-stone-400">
                    {" "}
                    (اختیاری)
                  </span>
                )}
              </label>
            )}

            {/* The remove control is a sibling of the upload button, never a
                child: interactive content inside a <button> is invalid HTML,
                and Enter/Space on it could re-open the picker instead of
                removing the file. The wrapper keeps it visually in place. */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  if (!busy) fileInputRef.current?.click();
                }}
                disabled={busy && !onCancel}
                aria-label={label ?? "آپلود تصویر"}
                aria-busy={busy}
                aria-describedby={error ? `${name}-error` : undefined}
                className={cn(
                  "w-full flex items-center gap-3 border border-dashed rounded-xl py-4 ps-4 cursor-pointer",
                  showRemove ? "pe-12" : "pe-4",
                  "transition motion-reduce:transition-none",
                  "border-stone-300 dark:border-white/10",
                  "bg-white dark:bg-night-800",
                  "hover:border-ember-500",
                  "disabled:opacity-60 disabled:cursor-wait",
                  error && "border-red-500"
                )}
              >
                {checking ? (
                  <Loader2 className="text-ember-600 dark:text-ember-500 w-6 h-6 animate-spin motion-reduce:animate-none shrink-0" />
                ) : (
                  <Icon className="text-ember-600 dark:text-ember-500 w-6 h-6 shrink-0" />
                )}
                <span className="text-sm text-stone-600 dark:text-stone-300 truncate flex-1 min-w-0">
                  {checking
                    ? "در حال بررسی تصویر..."
                    : field.value instanceof File
                      ? field.value.name
                      : field.value
                        ? "فایل انتخاب شده"
                        : "برای آپلود کلیک کنید (JPEG، PNG یا WebP)"}
                </span>
              </button>

              {showRemove && (
                <button
                  type="button"
                  onClick={removeFile}
                  aria-label="حذف فایل"
                  className="absolute end-4 top-1/2 -translate-y-1/2 rounded-full w-9 h-9 grid place-items-center hover:bg-red-100 dark:hover:bg-red-900/30 text-stone-500 dark:text-stone-400 hover:text-red-500 transition motion-reduce:transition-none shrink-0 cursor-pointer"
                >
                  <X size={16} />
                </button>
              )}
            </div>

            {(progress !== null || isProcessing) && (
              <UploadProgressBar
                progress={progress}
                processing={isProcessing}
              />
            )}

            {allowGallery && (
              <button
                type="button"
                onClick={() => {
                  if (!busy) setGalleryOpen(true);
                }}
                disabled={busy && !onCancel}
                className={cn(
                  "w-full flex items-center justify-center gap-2 py-2 rounded-xl border text-sm transition motion-reduce:transition-none cursor-pointer",
                  "border-stone-300 dark:border-white/10",
                  "bg-white dark:bg-night-800",
                  "text-stone-600 dark:text-stone-300",
                  "hover:border-ember-500 hover:text-ember-700 dark:hover:text-ember-500",
                  "disabled:opacity-60 disabled:cursor-wait"
                )}
              >
                <Images size={16} className="shrink-0" />
                انتخاب از گالری
              </button>
            )}

            <AnimatePresence>
              {shownPreview && (
                <motion.div
                  initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.9 }}
                  transition={{ duration: reduceMotion ? 0 : 0.2 }}
                  className="relative mt-2 w-28 h-28 rounded-lg overflow-hidden shadow-md group"
                >
                  <Image
                    src={shownPreview}
                    alt="پیش‌نمایش تصویر"
                    width={112}
                    height={112}
                    // Stored paths are backend bytes (see GalleryPickerDialog):
                    // always unoptimized so the browser fetches them directly.
                    unoptimized
                    className="w-full h-full object-cover"
                  />
                  {(preview || field.value) && (
                    <button
                      type="button"
                      onClick={removeFile}
                      disabled={busy && !onCancel}
                      aria-label="حذف تصویر"
                      className="absolute top-1 end-1 bg-black/50 text-white w-9 h-9 grid place-items-center rounded-full opacity-0 group-hover:opacity-100 focus:opacity-100 transition motion-reduce:transition-none cursor-pointer shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <X size={14} />
                    </button>
                  )}
                </motion.div>
              )}
            </AnimatePresence>

            <input
              type="file"
              accept={accept}
              ref={fileInputRef}
              className="hidden"
              onChange={handleFileChange}
            />

            {allowGallery && (
              <GalleryPickerDialog
                isOpen={galleryOpen}
                onClose={() => setGalleryOpen(false)}
                onSelect={(path) => {
                  setLocalError(null);
                  field.onChange(path);
                  setGalleryOpen(false);
                }}
              />
            )}

            {error && (
              <p id={`${name}-error`} role="alert" className="text-red-500 text-sm">
                {error}
              </p>
            )}
            <p className="text-xs text-stone-500 dark:text-stone-400">
              حداکثر حجم {maxSizeMB} مگابایت — فرمت‌های JPEG، PNG و WebP
            </p>
          </div>
        );
      }}
    />
  );
}
