import { Eye, EyeOff, LucideProps } from "lucide-react";
import {
  ChangeEvent,
  ForwardRefExoticComponent,
  HTMLAttributes,
  HTMLInputTypeAttribute,
  RefAttributes,
  useLayoutEffect,
  useRef,
  useState,
  useId,
} from "react";
import { Control, Controller } from "react-hook-form";
import { fieldAria, fieldErrorId } from "./field-a11y";

/**
 * A digit in any of the three scripts `libs/format.ts` accepts: Latin `0-9`,
 * Persian `۰-۹`, Arabic-Indic `٠-٩`. A Persian keyboard produces the middle
 * one, so counting Latin digits only would report "no digits typed yet".
 */
function isDigit(char: string): boolean {
  const code = char.codePointAt(0) ?? 0;
  return (
    (code >= 0x30 && code <= 0x39) || // 0-9
    (code >= 0x06f0 && code <= 0x06f9) || // ۰-۹
    (code >= 0x0660 && code <= 0x0669) // ٠-٩
  );
}

function caretAfterDigits(formatted: string, count: number): number {
  let seen = 0;
  let index = 0;

  while (index < formatted.length && seen < count) {
    if (isDigit(formatted.charAt(index))) seen += 1;
    index += 1;
  }

  return index;
}

function digitsBeforeCaret(raw: string, caret: number): number {
  let count = 0;
  for (let index = 0; index < caret; index += 1) {
    if (isDigit(raw.charAt(index))) count += 1;
  }
  return count;
}

interface InputFieldProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  control: Control<any>;
  name: string;
  /** DOM id of the control — pass with `label` and the label gets `htmlFor`. */
  id?: string;
  label?: string;
  /** Required (red asterisk) or optional (muted "(اختیاری)"). */
  requirement?: "required" | "optional";
  optionalLabel?: string;
  placeholder?: string;
  type?: HTMLInputTypeAttribute;
  /** Text direction. Defaults to "rtl"; numeric fields pass "ltr". */
  dir?: "rtl" | "ltr";
  inputMode?: HTMLAttributes<HTMLInputElement>["inputMode"];
  /** Display hook: turns the held value into the text shown in the box. */
  formatValue?: (value: string) => string;
  /** Counterpart to `formatValue`: typed text -> what the form stores. */
  parseValue?: (value: string) => unknown;
  Icon?: ForwardRefExoticComponent<
    Omit<LucideProps, "ref"> & RefAttributes<SVGSVGElement>
  >;
}

/**
 * Port of frontend/src/components/forms/fields/InputField.tsx — the single
 * text input of the design system, incl. the caret-preserving regroup logic
 * for numeric fields. DS v3 reskin (ember ring, stone/night surfaces,
 * logical padding): classes only, behavior unchanged.
 */
export function InputField({
  control,
  name,
  id,
  label,
  requirement,
  optionalLabel = "(اختیاری)",
  placeholder,
  type = "text",
  dir = "rtl",
  inputMode,
  formatValue,
  parseValue,
  Icon,
}: InputFieldProps) {
  const [showPassword, setShowPassword] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const caretRef = useRef<number | null>(null);
  const generatedId = useId();
  const controlId = id ?? generatedId;
  const errorId = fieldErrorId(controlId);

  useLayoutEffect(() => {
    const caret = caretRef.current;
    if (caret !== null && inputRef.current) {
      inputRef.current.setSelectionRange(caret, caret);
      caretRef.current = null;
    }
  });

  return (
    <Controller
      name={name}
      control={control}
      render={({ field, fieldState }) => {
        const displayValue = formatValue
          ? formatValue(String(field.value ?? ""))
          : field.value ?? "";

        const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
          const formatted = formatValue
            ? formatValue(e.target.value)
            : e.target.value;

          const caret = e.target.selectionStart;
          if (formatValue && caret !== null) {
            caretRef.current = caretAfterDigits(
              formatted,
              digitsBeforeCaret(e.target.value, caret),
            );
          }

          let next: unknown;
          if (type === "number") {
            const num = e.target.valueAsNumber;
            next = Number.isNaN(num) ? undefined : num;
          } else if (parseValue) {
            // An emptied box must stay empty so the schema rejects it with its
            // own Persian message instead of snapping back to a zero.
            next = formatted === "" ? "" : parseValue(formatted);
          } else {
            next = e.target.value;
          }

          field.onChange(next);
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
                    {optionalLabel ?? "(اختیاری)"}
                  </span>
                )}
              </label>
            )}

            <div className="relative">
              {Icon && (
                <Icon className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 w-5 h-5 text-stone-400 dark:text-stone-500" />
              )}

              <input
                dir={dir}
                {...field}
                type={
                  type === "password"
                    ? showPassword
                      ? "text"
                      : "password"
                    : type
                }
                inputMode={inputMode}
                id={controlId}
                value={displayValue}
                onChange={handleChange}
                ref={(el) => {
                  field.ref(el);
                  inputRef.current = el;
                }}
                placeholder={placeholder}
                aria-required={requirement === "required"}
                {...fieldAria({
                  controlId,
                  hasError: Boolean(fieldState.error),
                })}
                className={`w-full py-2 px-3 ${Icon ? "ps-10" : ""} ${
                  type === "password" ? "pe-10" : ""
                } rounded-xl border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-900 dark:text-stone-100 transition motion-reduce:transition-none focus:outline-none focus:ring-2 focus:ring-ember-500 ${
                  fieldState.error ? "border-red-500" : ""
                }`}
              />

              {type === "password" && (
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-label={showPassword ? "پنهان کردن رمز" : "نمایش رمز"}
                  className="absolute end-3 top-1/2 -translate-y-1/2 text-stone-500 hover:text-stone-700 dark:text-stone-400 dark:hover:text-stone-200 transition-colors motion-reduce:transition-none"
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              )}
            </div>

            {fieldState.error && (
              <p id={errorId} className="text-red-500 text-sm">
                {fieldState.error.message}
              </p>
            )}
          </div>
        );
      }}
    />
  );
}
