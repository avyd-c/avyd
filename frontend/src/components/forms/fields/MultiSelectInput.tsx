"use client";
import { Control, Controller } from "react-hook-form";
import {
  ForwardRefExoticComponent,
  RefAttributes,
  useEffect,
  useRef,
  useState,
} from "react";
import { ChevronDown, LucideProps, X } from "lucide-react";

interface Option {
  value: string;
  label: string;
}

interface MultiSelectInputProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  control: Control<any>;
  name: string;
  label?: string;
  placeholder?: string;
  options: Option[];
  Icon?: ForwardRefExoticComponent<
    Omit<LucideProps, "ref"> & RefAttributes<SVGSVGElement>
  >;
}

export function MultiSelectInput({
  control,
  name,
  label,
  placeholder,
  options,
  Icon,
}: MultiSelectInputProps) {
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // بستن منو با کلیک بیرون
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
        const selectedValues: string[] = field.value || [];

        const toggleValue = (val: string) => {
          const newValue = selectedValues.includes(val)
            ? selectedValues.filter((v) => v !== val)
            : [...selectedValues, val];
          field.onChange(newValue);
        };

        const removeValue = (val: string) => {
          field.onChange(selectedValues.filter((v) => v !== val));
        };

        return (
          <div className="flex flex-col space-y-1 relative" ref={dropdownRef}>
            {label && (
              <label className="text-sm font-medium text-stone-700 dark:text-stone-300">
                {label}
              </label>
            )}

            <div
              className="relative"
              onClick={() => setIsOpen((prev) => !prev)}
            >
              {Icon && (
                <Icon className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 w-5 h-5 text-stone-400 dark:text-stone-500" />
              )}

              <div
                dir="rtl"
                className={`w-full min-h-[40px] flex flex-wrap items-center gap-1 rounded-xl border cursor-pointer py-2 px-3 ${
                  Icon ? "ps-10" : ""
                } pe-8 border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-900 dark:text-stone-100 transition motion-reduce:transition-none focus:outline-none focus:ring-2 focus:ring-ember-500 ${
                  fieldState.error ? "border-red-500" : ""
                }`}
              >
                {selectedValues.length > 0 ? (
                  selectedValues.map((val) => {
                    const opt = options.find((o) => o.value === val);
                    return (
                      <span
                        key={val}
                        className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs bg-stone-100 text-stone-700 dark:bg-white/10 dark:text-stone-200"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {opt?.label}
                        <button
                          type="button"
                          onClick={() => removeValue(val)}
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
            </div>

            {isOpen && (
              <div
                className="absolute top-full mt-1 start-0 end-0 z-10
                rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10
                shadow-sm max-h-40 overflow-auto p-1"
              >
                {options.map((opt) => (
                  <div
                    key={opt.value}
                    onClick={() => toggleValue(opt.value)}
                    className={`flex items-center gap-2 px-3 py-2 cursor-pointer rounded-xl text-sm transition motion-reduce:transition-none
                    hover:bg-stone-100 dark:hover:bg-white/10
                    ${
                      selectedValues.includes(opt.value)
                        ? "bg-stone-100 dark:bg-white/10"
                        : ""
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={selectedValues.includes(opt.value)}
                      readOnly
                      className="accent-ember-500"
                    />
                    <span className="text-stone-700 dark:text-stone-200">{opt.label}</span>
                  </div>
                ))}
              </div>
            )}

            {fieldState.error && (
              <p className="text-red-500 text-sm">{fieldState.error.message}</p>
            )}
          </div>
        );
      }}
    />
  );
}
