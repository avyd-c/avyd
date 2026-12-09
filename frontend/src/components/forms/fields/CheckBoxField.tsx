"use client";
import { LucideProps } from "lucide-react";
import { ForwardRefExoticComponent, RefAttributes } from "react";
import { Control, Controller } from "react-hook-form";

interface CheckBoxFieldProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  control: Control<any>;
  name: string;
  label?: string;
  placeholder?: string;
  Icon?: ForwardRefExoticComponent<
    Omit<LucideProps, "ref"> & RefAttributes<SVGSVGElement>
  >;
}

export function CheckBoxField({
  control,
  name,
  label,
  placeholder,
  Icon,
}: CheckBoxFieldProps) {
  return (
    <Controller
      name={name}
      control={control}
      render={({ field, fieldState }) => {
        return (
          <div className="flex items-center gap-3">
            {label && (
              <label
                htmlFor={name}
                className="text-sm font-medium text-stone-700 dark:text-stone-300"
              >
                {label}
              </label>
            )}

            {/* Input Wrapper */}
            <div className="relative">
              {Icon && (
                <Icon className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 w-5 h-5 text-stone-400 dark:text-stone-500" />
              )}

              <input
                dir="rtl"
                {...field}
                type="checkbox"
                checked={field.value ? true : false}
                onChange={(e) => field.onChange(e.target.checked)}
                placeholder={placeholder}
                className="w-5 h-5 rounded accent-ember-500 cursor-pointer"
                id={name}
              />
            </div>

            {fieldState.error && (
              <p className="text-red-500 text-sm">{fieldState.error.message}</p>
            )}
          </div>
        );
      }}
    />
  );
}
