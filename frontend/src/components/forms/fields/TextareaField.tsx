"use client";
import { useId } from "react";
import { Control, Controller } from "react-hook-form";
import { formatNumber } from "@/libs/price";

interface TextareaFieldProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  control: Control<any>;
  name: string;
  id?: string;
  label?: string;
  /**
   * `aria-required` marker only, never the native `required`: the browser's
   * own message would preempt the Persian zod message.
   */
  requirement?: "required" | "optional";
  optionalLabel?: string;
  placeholder?: string;
  rows?: number;
  /** Forwarded as the native attribute and shown as a Persian-digit counter. */
  maxLength?: number;
  dir?: "rtl" | "ltr";
  hint?: string;
}

/**
 * Multi-line text field sharing `InputField`'s surface and label/error
 * contract. The campaign message body is the first caller (#209).
 */
export function TextareaField({
  control,
  name,
  id,
  label,
  requirement,
  optionalLabel = "(اختیاری)",
  placeholder,
  rows = 5,
  maxLength,
  dir = "rtl",
  hint,
}: TextareaFieldProps) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;

  return (
    <Controller
      name={name}
      control={control}
      render={({ field, fieldState }) => {
        const value = typeof field.value === "string" ? field.value : "";
        const describedBy =
          [
            fieldState.error ? `${fieldId}-error` : null,
            hint ? `${fieldId}-hint` : null,
            maxLength !== undefined ? `${fieldId}-counter` : null,
          ]
            .filter(Boolean)
            .join(" ") || undefined;
        return (
          <div className="flex flex-col space-y-1">
            {label && (
              <label
                htmlFor={fieldId}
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
                  <span className="text-xs font-normal text-stone-500 dark:text-stone-400">
                    {" "}
                    {optionalLabel}
                  </span>
                )}
              </label>
            )}

            <textarea
              {...field}
              value={value}
              id={fieldId}
              dir={dir}
              rows={rows}
              maxLength={maxLength}
              placeholder={placeholder}
              aria-invalid={fieldState.error ? true : undefined}
              aria-describedby={describedBy}
              aria-required={requirement === "required"}
              className={`w-full py-2 px-3 rounded-xl border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-900 dark:text-stone-100 transition motion-reduce:transition-none focus:outline-none focus:ring-2 focus:ring-ember-500 resize-y min-h-24 ${
                fieldState.error ? "border-red-500" : ""
              }`}
            />

            {(hint || maxLength !== undefined) && (
              <div className="flex flex-wrap items-start justify-between gap-2">
                {hint && (
                  <span
                    id={`${fieldId}-hint`}
                    className="min-w-0 text-xs text-stone-500 dark:text-stone-400"
                  >
                    {hint}
                  </span>
                )}
                {maxLength !== undefined && (
                  <span
                    id={`${fieldId}-counter`}
                    className={`shrink-0 text-xs ${
                      value.length >= maxLength
                        ? "text-red-500"
                        : "text-stone-500 dark:text-stone-400"
                    }`}
                  >
                    {formatNumber(value.length)} / {formatNumber(maxLength)}
                  </span>
                )}
              </div>
            )}

            {fieldState.error && (
              <p id={`${fieldId}-error`} className="text-red-500 text-sm">
                {fieldState.error.message}
              </p>
            )}
          </div>
        );
      }}
    />
  );
}
