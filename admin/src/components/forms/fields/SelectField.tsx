import { ForwardRefExoticComponent, RefAttributes, useId } from "react";
import { Control, Controller } from "react-hook-form";
import { ChevronDown, LucideProps } from "lucide-react";
import { fieldAria, fieldErrorId } from "./field-a11y";

interface Option {
  value: string;
  label: string;
}

interface SelectInputProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  control: Control<any>;
  name: string;
  label?: string;
  /** DOM id of the control — falls back to a generated unique id. */
  id?: string;
  requirement?: "required" | "optional";
  placeholder?: string;
  options: Option[];
  dir?: "rtl" | "ltr";
  optionalLabel?: string;
  Icon?: ForwardRefExoticComponent<
    Omit<LucideProps, "ref"> & RefAttributes<SVGSVGElement>
  >;
}

/** DS v3 reskin of frontend/src/components/forms/fields/SelectField.tsx (RTL arrow on the end side). Classes only, behavior unchanged. */
export function SelectInput({
  control,
  name,
  label,
  id,
  requirement,
  placeholder,
  options,
  dir = "rtl",
  optionalLabel = "(اختیاری)",
  Icon,
}: SelectInputProps) {
  const generatedId = useId();
  const controlId = id ?? generatedId;
  const errorId = fieldErrorId(controlId);
  return (
    <Controller
      name={name}
      control={control}
      render={({ field, fieldState }) => (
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
                  {optionalLabel}
                </span>
              )}
            </label>
          )}

          <div className="relative">
            {Icon && (
              <Icon className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 w-5 h-5 text-stone-400 dark:text-stone-500" />
            )}

            <select
              id={controlId}
              dir={dir}
              {...field}
              value={field.value ?? ""}
              // aria-only, never native `required`: native validation would
              // preempt zod's Persian message with the browser's own one.
              aria-required={requirement === "required"}
              {...fieldAria({
                controlId,
                hasError: Boolean(fieldState.error),
              })}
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

            <ChevronDown
              size={16}
              className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-stone-500 dark:text-stone-400"
            />
          </div>

          {fieldState.error && (
            <p id={errorId} className="text-red-500 text-sm">
              {fieldState.error.message}
            </p>
          )}
        </div>
      )}
    />
  );
}
