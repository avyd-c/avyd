import { useEffect, useRef, useState, useId } from "react";
import type { ControllerFieldState, ControllerRenderProps } from "react-hook-form";
import { Control, Controller } from "react-hook-form";
import { ImagePlus, X } from "lucide-react";
import { shouldOpenFilePicker } from "./file-upload";
import { fieldAria, fieldErrorId } from "./field-a11y";
// Note: forward imports below are fine; restructure imports.
// Existing image URL is assumed to be already absolute/relative-final (the
// parent passes `buildImageUrl(user.logo)`). Do NOT re-prefix here.

interface FileUploadFieldProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  control: Control<any>;
  name: string;
  label?: string;
  id?: string;
  accept?: string;
  existingUrl?: string;
  requirement?: "required" | "optional";
}

/**
 * Minimal port of frontend/src/components/forms/fields/FileUploadField.tsx:
 * a native single-image picker that stores a `File` in the form and shows a
 * preview of the existing image when one is provided. DS v3 reskin
 * (stone/night dropzone, ember upload accent, logical margin): classes only,
 * props and wiring unchanged. No progress prop exists on this port, so there
 * is no progress bar to tokenize — the DS v3 `bg-ember-500` progress fill
 * applies if one is ever wired here.
 */
export function FileUploadField({
  control,
  name,
  label,
  id,
  accept = "image/*",
  existingUrl,
  requirement,
}: FileUploadFieldProps) {
  return (
    <Controller
      name={name}
      control={control}
      render={({ field, fieldState }) => (
        <FileUploadInput
          field={field}
          fieldState={fieldState}
          label={label}
          id={id}
          accept={accept}
          existingUrl={existingUrl}
          requirement={requirement}
        />
      )}
    />
  );
}

/**
 * Inner component so hooks live at component top-level (never inside the
 * `Controller render` callback). Clear emits `""`, which the admin
 * `editUserSchema` explicitly allows (`z.file().optional().or(z.literal(""))`).
 */
function FileUploadInput({
  field,
  fieldState,
  label,
  id,
  accept,
  existingUrl,
  requirement,
}: {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  field: ControllerRenderProps<Record<string, any>, string>;
  fieldState: ControllerFieldState;
  label?: string;
  id?: string;
  accept: string;
  existingUrl?: string;
  requirement?: "required" | "optional";
}) {
  const [preview, setPreview] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const generatedId = useId();
  const controlId = id ?? generatedId;
  const errorId = fieldErrorId(controlId);

  useEffect(() => {
    if (field.value instanceof File) {
      const url = URL.createObjectURL(field.value as File);
      setPreview(url);
      return () => URL.revokeObjectURL(url);
    }
    setPreview(existingUrl ? existingUrl : null);
  }, [field.value, existingUrl]);

  return (
          <div className="flex flex-col space-y-1">
            {label && (
              <label
                htmlFor={controlId}
                className="text-sm font-medium text-stone-700 dark:text-stone-300"
              >
                {label}
                {requirement === "required" && (
                  <span className="text-red-500" aria-hidden="true">
                    {" "}
                    *
                  </span>
                )}
                {requirement === "optional" && (
                  <span className="text-xs font-normal text-stone-400 dark:text-stone-500">
                    {" "}
                    (اختیاری)
                  </span>
                )}
              </label>
            )}

            {/* The remove control is a sibling of the dropzone, never a child:
                a button nested in role="button" is invalid ARIA, and its
                Enter/Space would otherwise open the picker instead of removing
                the file. The wrapper keeps the control visually in place. */}
            <div className="relative">
              <div
                role="button"
                tabIndex={0}
                aria-label={label ?? "انتخاب تصویر"}
                {...fieldAria({
                  controlId,
                  hasError: Boolean(fieldState.error),
                })}
                className={`rounded-xl border border-dashed border-stone-300 dark:border-white/15 hover:border-ember-500 bg-white dark:bg-night-800 py-4 ps-4 ${
                  field.value instanceof File ? "pe-12" : "pe-4"
                } flex items-center gap-3 cursor-pointer transition motion-reduce:transition-none ${
                  fieldState.error ? "border-red-500" : ""
                }`}
                onClick={() => inputRef.current?.click()}
                onKeyDown={(e) => {
                  if (
                    !shouldOpenFilePicker(e.key, e.target === e.currentTarget)
                  )
                    return;
                  e.preventDefault();
                  inputRef.current?.click();
                }}
              >
                {preview ? (
                  <img
                    src={preview}
                    alt="preview"
                    className="w-16 h-16 object-cover rounded-lg"
                  />
                ) : (
                  <ImagePlus className="w-8 h-8 shrink-0 text-ember-600 dark:text-ember-100" />
                )}
                <span className="text-sm text-stone-600 dark:text-stone-300">
                  {field.value instanceof File
                    ? (field.value as File).name
                    : "انتخاب تصویر (اختیاری)"}
                </span>
              </div>
              {field.value instanceof File && (
                <button
                  type="button"
                  onClick={() => field.onChange("")}
                  className="absolute end-4 top-1/2 -translate-y-1/2 p-1 rounded-lg hover:bg-stone-100 dark:hover:bg-white/10 text-stone-500 dark:text-stone-400"
                  aria-label="حذف تصویر"
                >
                  <X size={16} />
                </button>
              )}
            </div>

            <input
              id={controlId}
              ref={inputRef}
              type="file"
              accept={accept}
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) field.onChange(file);
              }}
            />

            {fieldState.error && (
              <p id={errorId} className="text-red-500 text-sm">
                {fieldState.error.message}
              </p>
            )}
          </div>
  );
}