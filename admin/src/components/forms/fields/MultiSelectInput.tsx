import { useEffect, useRef, useState, useId } from "react";
import type { LucideIcon } from "lucide-react";
import { Control, Controller } from "react-hook-form";
import { ChevronDown, X } from "lucide-react";

interface Option {
  value: string;
  label: string;
}

interface MultiSelectInputProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  control: Control<any>;
  name: string;
  label?: string;
  id?: string;
  placeholder?: string;
  options: Option[];
  requirement?: "required" | "optional";
  Icon?: LucideIcon;
}

/**
 * DS v3 multi-select: selected values render as neutral Badge chips inside a
 * DS v3 input box; the option list opens in a Card-shell dropdown with
 * ember checkboxes. Stores a `string[]` of selected values — Controller
 * wiring, props and emitted FormData shape unchanged.
 */
export function MultiSelectInput({
  control,
  name,
  label,
  id,
  placeholder,
  options,
  requirement,
  Icon,
}: MultiSelectInputProps) {
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const generatedId = useId();
  const controlId = id ?? generatedId;

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(e.target as Node)
      ) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  return (
    <Controller
      name={name}
      control={control}
      render={({ field, fieldState }) => {
        const selected: string[] = Array.isArray(field.value)
          ? (field.value as string[])
          : [];
        const toggle = (value: string) => {
          if (selected.includes(value)) {
            field.onChange(selected.filter((v) => v !== value));
          } else {
            field.onChange([...selected, value]);
          }
        };
        const removeValue = (value: string) => {
          field.onChange(selected.filter((v) => v !== value));
        };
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

            <div className="relative" ref={dropdownRef}>
              {Icon && (
                <Icon
                  size={18}
                  className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-stone-400 dark:text-stone-500"
                  aria-hidden="true"
                />
              )}
              <div
                id={controlId}
                role="combobox"
                aria-expanded={isOpen}
                aria-haspopup="listbox"
                aria-label={label ?? placeholder ?? "انتخاب"}
                tabIndex={0}
                dir="rtl"
                onClick={() => setIsOpen((prev) => !prev)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setIsOpen((prev) => !prev);
                  }
                }}
                className={`w-full min-h-[40px] flex flex-wrap items-center gap-1 rounded-xl border cursor-pointer py-2 px-3 ${Icon ? "ps-10" : ""} pe-8 border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-900 dark:text-stone-100 transition motion-reduce:transition-none focus:outline-none focus:ring-2 focus:ring-ember-500 ${
                  fieldState.error ? "border-red-500" : ""
                }`}
              >
                {selected.length > 0 ? (
                  selected.map((val) => {
                    const opt = options.find((o) => o.value === val);
                    return (
                      <span
                        key={val}
                        className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs bg-stone-100 text-stone-700 dark:bg-white/10 dark:text-stone-200"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {opt?.label ?? val}
                        <button
                          type="button"
                          onClick={() => removeValue(val)}
                          aria-label={`حذف ${opt?.label ?? val}`}
                          className="text-stone-500 hover:text-stone-700 dark:text-stone-400 dark:hover:text-stone-200 transition-colors"
                        >
                          <X size={12} />
                        </button>
                      </span>
                    );
                  })
                ) : (
                  <span className="text-sm text-stone-400 dark:text-stone-500">
                    {placeholder || "انتخاب کنید"}
                  </span>
                )}
              </div>

              <ChevronDown
                size={16}
                className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-stone-500 dark:text-stone-400"
              />

              {isOpen && (
                <div className="absolute top-full mt-1 start-0 end-0 z-10 rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm max-h-40 overflow-auto p-1">
                  {options.map((opt) => {
                    const isActive = selected.includes(opt.value);
                    return (
                      <button
                        type="button"
                        key={opt.value}
                        onClick={() => toggle(opt.value)}
                        className={`w-full flex items-center gap-2 px-3 py-2 cursor-pointer rounded-xl text-sm transition motion-reduce:transition-none hover:bg-stone-100 dark:hover:bg-white/10 ${
                          isActive ? "bg-stone-100 dark:bg-white/10" : ""
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isActive}
                          readOnly
                          tabIndex={-1}
                          className="accent-ember-500 pointer-events-none"
                        />
                        <span className="text-stone-700 dark:text-stone-200">
                          {opt.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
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
