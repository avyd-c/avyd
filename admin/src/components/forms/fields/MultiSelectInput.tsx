import { useEffect, useId, useReducer, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import type { LucideIcon } from "lucide-react";
import { Control, Controller } from "react-hook-form";
import { Check, ChevronDown, X } from "lucide-react";
import {
  NO_ACTIVE_OPTION,
  activeIndexReducer,
  toggleSelectedValue,
} from "./multi-select";

interface Option {
  value: string;
  label: string;
}

interface MultiSelectInputProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  control: Control<any>;
  name: string;
  label?: string;
  /** DOM id of the combobox. Generated with `useId` when omitted. */
  id?: string;
  placeholder?: string;
  options: Option[];
  requirement?: "required" | "optional";
  Icon?: LucideIcon;
}

/**
 * DS v3 multi-select: selected values render as neutral Badge chips inside a
 * DS v3 input box; the option list opens in a Card-shell dropdown. Stores a
 * `string[]` of selected values — Controller wiring, props and emitted FormData
 * shape unchanged.
 *
 * WAI-ARIA combobox + listbox: the trigger keeps focus and points at the
 * highlighted option with `aria-activedescendant`; options are `option`s with
 * `aria-selected` (no nested checkbox); each chip has a named remove button.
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
  const [activeIndex, dispatch] = useReducer(
    activeIndexReducer,
    NO_ACTIVE_OPTION,
  );
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const baseId = useId();
  const controlId = id ?? `${baseId}-combobox`;
  const listboxId = `${baseId}-listbox`;
  const labelId = `${baseId}-label`;
  const optionId = (index: number) => `${baseId}-option-${index}`;

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(e.target as Node)
      ) {
        setIsOpen(false);
        dispatch({ type: "close" });
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Keep the highlighted option inside the scrollable listbox.
  useEffect(() => {
    if (!isOpen || activeIndex < 0) return;
    document
      .getElementById(`${baseId}-option-${activeIndex}`)
      ?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, baseId, isOpen]);

  return (
    <Controller
      name={name}
      control={control}
      render={({ field, fieldState }) => {
        const selected: string[] = Array.isArray(field.value)
          ? (field.value as string[])
          : [];

        const openAt = (start?: number) => {
          const firstSelected = options.findIndex((option) =>
            selected.includes(option.value),
          );
          dispatch({
            type: "open",
            count: options.length,
            start: start ?? (firstSelected >= 0 ? firstSelected : undefined),
          });
          setIsOpen(true);
        };

        const close = () => {
          dispatch({ type: "close" });
          setIsOpen(false);
        };

        const toggleOpen = () => {
          if (isOpen) close();
          else openAt();
        };

        const toggle = (value: string) => {
          field.onChange(toggleSelectedValue(selected, value));
        };

        const removeValue = (value: string) => {
          field.onChange(selected.filter((v) => v !== value));
        };

        const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
          switch (event.key) {
            case "ArrowDown":
              event.preventDefault();
              if (isOpen) dispatch({ type: "next", count: options.length });
              else openAt();
              break;
            case "ArrowUp":
              event.preventDefault();
              if (isOpen) dispatch({ type: "previous", count: options.length });
              else openAt(options.length - 1);
              break;
            case "Home":
              if (isOpen) {
                event.preventDefault();
                dispatch({ type: "first", count: options.length });
              }
              break;
            case "End":
              if (isOpen) {
                event.preventDefault();
                dispatch({ type: "last", count: options.length });
              }
              break;
            case "Enter":
              event.preventDefault();
              if (!isOpen) {
                openAt();
              } else if (activeIndex >= 0 && activeIndex < options.length) {
                toggle(options[activeIndex].value);
              }
              break;
            case " ":
              event.preventDefault();
              toggleOpen();
              break;
            case "Escape":
              if (isOpen) {
                event.preventDefault();
                close();
                triggerRef.current?.focus();
              }
              break;
            case "Tab":
              if (isOpen) close();
              break;
          }
        };

        return (
          <div className="flex flex-col space-y-1" ref={dropdownRef}>
            {label && (
              <label
                id={labelId}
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

            <div className="relative">
              {Icon && (
                <Icon
                  size={18}
                  className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-stone-400 dark:text-stone-500"
                  aria-hidden="true"
                />
              )}
              <div
                dir="rtl"
                onClick={() => {
                  triggerRef.current?.focus();
                  if (!isOpen) openAt();
                }}
                className={`w-full min-h-[40px] flex flex-wrap items-center gap-1 rounded-xl border cursor-pointer py-2 px-3 ${
                  Icon ? "ps-10" : ""
                } pe-8 border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-900 dark:text-stone-100 transition motion-reduce:transition-none focus-within:ring-2 focus-within:ring-ember-500 focus-within:outline-none ${
                  fieldState.error ? "border-red-500" : ""
                }`}
              >
                {selected.map((val) => {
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
                        aria-label={`حذف ${opt?.label ?? val}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          removeValue(val);
                        }}
                        className="text-stone-500 hover:text-stone-700 dark:text-stone-400 dark:hover:text-stone-200 transition-colors motion-reduce:transition-none rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-ember-500"
                      >
                        <X size={12} aria-hidden="true" />
                      </button>
                    </span>
                  );
                })}

                <button
                  ref={triggerRef}
                  id={controlId}
                  type="button"
                  role="combobox"
                  aria-expanded={isOpen}
                  aria-haspopup="listbox"
                  aria-controls={isOpen ? listboxId : undefined}
                  aria-activedescendant={
                    isOpen && activeIndex >= 0
                      ? optionId(activeIndex)
                      : undefined
                  }
                  aria-labelledby={label ? labelId : undefined}
                  aria-label={label ? undefined : placeholder || "انتخاب"}
                  aria-invalid={fieldState.error ? true : undefined}
                  aria-describedby={
                    fieldState.error ? `${controlId}-error` : undefined
                  }
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleOpen();
                  }}
                  onKeyDown={handleKeyDown}
                  className="flex-1 min-w-4 bg-transparent text-start text-sm text-stone-900 dark:text-stone-100 cursor-pointer focus:outline-none"
                >
                  {selected.length === 0 && (
                    <span className="text-sm text-stone-400 dark:text-stone-500">
                      {placeholder || "انتخاب کنید"}
                    </span>
                  )}
                </button>
              </div>

              <ChevronDown
                size={16}
                aria-hidden="true"
                className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-stone-500 dark:text-stone-400"
              />

              {isOpen && (
                <ul
                  id={listboxId}
                  role="listbox"
                  aria-multiselectable="true"
                  aria-labelledby={label ? labelId : undefined}
                  aria-label={label ? undefined : placeholder || "انتخاب"}
                  className="absolute top-full mt-1 start-0 end-0 z-10 rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm max-h-40 overflow-auto p-1 m-0 list-none"
                >
                  {options.length === 0 && (
                    <li
                      role="option"
                      aria-selected="false"
                      aria-disabled="true"
                      className="px-3 py-2 text-sm text-stone-500 dark:text-stone-400"
                    >
                      گزینه‌ای وجود ندارد
                    </li>
                  )}
                  {options.map((opt, index) => {
                    const isSelected = selected.includes(opt.value);
                    return (
                      <li
                        key={opt.value}
                        id={optionId(index)}
                        role="option"
                        aria-selected={isSelected}
                        onMouseDown={(e) => e.preventDefault()}
                        onMouseEnter={() =>
                          dispatch({
                            type: "set",
                            index,
                            count: options.length,
                          })
                        }
                        onClick={() => toggle(opt.value)}
                        className={`flex items-center justify-between gap-2 px-3 py-2 cursor-pointer rounded-xl text-sm transition motion-reduce:transition-none ${
                          index === activeIndex
                            ? "bg-ember-50 dark:bg-ember-500/15"
                            : "hover:bg-stone-100 dark:hover:bg-white/10"
                        } ${isSelected ? "font-medium" : ""}`}
                      >
                        <span className="text-stone-700 dark:text-stone-200">
                          {opt.label}
                        </span>
                        {isSelected && (
                          <Check
                            size={14}
                            aria-hidden="true"
                            className="shrink-0 text-ember-600 dark:text-ember-100"
                          />
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {fieldState.error && (
              <p id={`${controlId}-error`} className="text-red-500 text-sm">
                {fieldState.error.message}
              </p>
            )}
          </div>
        );
      }}
    />
  );
}
