"use client";
import { ForwardRefExoticComponent, RefAttributes, useId } from "react";
import { Control, Controller } from "react-hook-form";
import { ChevronDown, LucideProps } from "lucide-react";

interface Option {
  value: string;
  label: string;
}

interface SelectInputProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  control: Control<any>;
  name: string;
  id?: string;
  label?: string;
  /**
   * Marks the field as required (red asterisk + `aria-required`) or
   * optional (muted "(اختیاری)"). Omit for no marker at all.
   */
  requirement?: "required" | "optional";
  placeholder?: string;
  options: Option[];
  /**
   * Control direction. Defaults to `rtl` — every dashboard caller is Persian.
   * The customer-facing checkout passes the active menu language's direction,
   * so an English/Turkish page gets an LTR dropdown.
   */
  dir?: "rtl" | "ltr";
  /** Marker text for `requirement="optional"`. Defaults to the Persian marker. */
  optionalLabel?: string;
  Icon?: ForwardRefExoticComponent<
    Omit<LucideProps, "ref"> & RefAttributes<SVGSVGElement>
  >;
}

export function SelectInput({
  control,
  name,
  id,
  label,
  requirement,
  placeholder,
  options,
  dir = "rtl",
  optionalLabel = "(اختیاری)",
  Icon,
}: SelectInputProps) {
  const generatedId = useId();
  const selectId = id ?? generatedId;
  return (
    <Controller
      name={name}
      control={control}
      render={({ field, fieldState }) => (
        <div className="flex flex-col space-y-1">
          {label && (
            <label
              htmlFor={selectId}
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
                  {optionalLabel}
                </span>
              )}
            </label>
          )}

          {/* Select Wrapper */}
          <div className="relative">
            {Icon && (
              <Icon className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 w-5 h-5 text-stone-400 dark:text-stone-500" />
            )}

            <select
              dir={dir}
              {...field}
              id={selectId}
              value={field.value ?? ""}
              aria-invalid={fieldState.error ? true : undefined}
              aria-describedby={fieldState.error ? `${selectId}-error` : undefined}
              // aria-only, never native `required` (see prop docs): native
              // validation would preempt zod's Persian message with the
              // browser's own non-Persian one.
              aria-required={requirement === "required"}
              className={`w-full py-2 px-3 appearance-none cursor-pointer ${
                Icon ? "ps-10" : ""
              } pe-8 rounded-xl border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-900 dark:text-stone-100 transition motion-reduce:transition-none focus:outline-none focus:ring-2 focus:ring-ember-500 ${
                fieldState.error ? "border-red-500" : ""
              }`}
            >
              {placeholder && (
                <option value="" disabled hidden>
                  {placeholder}
                </option>
              )}
              {options.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            {/* فلش سمت پایان (RTL: چپ) */}
            <ChevronDown
              size={16}
              className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-stone-500 dark:text-stone-400"
            />
          </div>

          {fieldState.error && (
            <p id={`${selectId}-error`} className="text-red-500 text-sm">
              {fieldState.error.message}
            </p>
          )}
        </div>
      )}
    />
  );
}
