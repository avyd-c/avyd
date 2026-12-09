"use client";
import { Eye, EyeOff, LucideProps } from "lucide-react";
import {
  ChangeEvent,
  ForwardRefExoticComponent,
  HTMLAttributes,
  HTMLInputTypeAttribute,
  RefAttributes,
  useLayoutEffect,
  useRef,
  useId,
  useState,
} from "react";
import { Control, Controller } from "react-hook-form";

/**
 * A digit in any of the three scripts `libs/price.ts` → `normalizeDigits`
 * accepts: Latin `0-9`, Persian `۰-۹`, Arabic-Indic `٠-٩`. A Persian keyboard
 * produces the middle one, so counting Latin digits only would report "no digits
 * typed yet" and pin the caret to the start of the box.
 */
function isDigit(char: string): boolean {
  const code = char.codePointAt(0) ?? 0;
  return (
    (code >= 0x30 && code <= 0x39) || // 0-9
    (code >= 0x06f0 && code <= 0x06f9) || // ۰-۹
    (code >= 0x0660 && code <= 0x0669) // ٠-٩
  );
}

/**
 * Index in `formatted` sitting just after its first `count` digits. Group
 * commas and a decimal point never count, so "185,000" with the caret after
 * "18" (2 digits) maps to index 2 — between the "8" and the first comma. A
 * `count` of 0 gives 0 (caret before everything) and a `count` at or above the
 * digit total gives the length (caret at the end).
 */
function caretAfterDigits(formatted: string, count: number): number {
  let seen = 0;
  let index = 0;

  while (index < formatted.length && seen < count) {
    if (isDigit(formatted.charAt(index))) seen += 1;
    index += 1;
  }

  return index;
}

/**
 * How many digits sit before `caret` in the raw text the user just typed. It
 * counts all three scripts, because that text is whatever the keyboard produced
 * and has not been normalised yet.
 */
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
  /**
   * DOM id of the control. Pass it together with `label` and the label gets
   * `htmlFor`, so clicking the label focuses the box.
   */
  id?: string;
  label?: string;
  /**
   * Marks the field as required (red asterisk + `aria-required`) or
   * optional (muted "(اختیاری)"). Omit for no marker at all.
   *
   * `aria-required`, never the native `required`: a native one lets the browser
   * block submit with its own non-Persian message, which preempts the Persian
   * zod message from `features/<domain>/schemas.ts`.
   */
  requirement?: "required" | "optional";
  /**
   * Marker text for `requirement="optional"`. Defaults to the Persian marker;
   * the customer-facing checkout passes its own so an English or Turkish page
   * does not show a Persian "(اختیاری)".
   */
  optionalLabel?: string;
  placeholder?: string;
  type?: HTMLInputTypeAttribute;
  /**
   * Text direction of the control. Defaults to "rtl" — the app is RTL — and the
   * numeric fields (`PriceField`, `NumericField`) pass "ltr", which
   * `frontend/AGENTS.md` §0.1 reserves for OTP / numeric codes.
   */
  dir?: "rtl" | "ltr";
  /** Forwarded to the `<input>`; the numeric fields pass "numeric". */
  inputMode?: HTMLAttributes<HTMLInputElement>["inputMode"];
  /**
   * Optional display hook for numeric fields: turns the value react-hook-form
   * holds into the text shown in the box (e.g. regrouping to "1,850,000").
   * Omit it and the raw value is shown, exactly as before.
   *
   * Because the regrouping rewrites the whole text on every keystroke, giving
   * this hook also switches the control to caret-preserving mode — see the
   * `caretRef` comment in the component below.
   */
  formatValue?: (value: string) => string;
  /**
   * Optional counterpart to `formatValue`: turns the text the user typed into
   * what react-hook-form receives. Used by the numeric fields to store a real
   * `number` instead of a formatted string (see `@/libs/price`). Omit it and
   * the raw string is stored, exactly as before.
   *
   * An emptied box is the one input `parseValue` never sees: it stores `""` so
   * the box can be cleared instead of snapping back to a zero.
   */
  parseValue?: (value: string) => unknown;
  Icon?: ForwardRefExoticComponent<
    Omit<LucideProps, "ref"> & RefAttributes<SVGSVGElement>
  >;
}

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
  const inputId = id ?? generatedId;

  // A regrouped price ("185000" -> "185,000") is re-written into `node.value`
  // on every keystroke, and a browser that sees its value reassigned drops the
  // caret at the end. That is why typing a digit in the middle of a price
  // jumped away and Backspace ate the last digit instead of the one before the
  // caret. The change handler below remembers where the caret was, counted in
  // digits, and this puts it back — after the DOM write, before the next paint.
  // Only `formatValue` ever arms it, so a plain text field is untouched.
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
        // Without `formatValue` this stays exactly `field.value ?? ""`.
        const displayValue = formatValue
          ? formatValue(String(field.value ?? ""))
          : field.value ?? "";

        const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
          const formatted = formatValue
            ? formatValue(e.target.value)
            : e.target.value;

          // Read the caret before the regroup and record it in digits, so a
          // comma the regroup inserted or dropped cannot shift it. Caret at the
          // end maps to the end, which is what typing there already did.
          const caret = e.target.selectionStart;
          if (formatValue && caret !== null) {
            caretRef.current = caretAfterDigits(
              formatted,
              digitsBeforeCaret(e.target.value, caret)
            );
          }

          let next: unknown;
          if (type === "number") {
            next = e.target.valueAsNumber || 0;
          } else if (parseValue) {
            // An emptied box must stay empty. `parseNumericInput("")` is 0, and
            // a 0 re-renders as "0" — select-all + Backspace used to refill the
            // box with 0 instead of clearing it. "" reads as empty and lets the
            // schema reject it with its own Persian message.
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
                htmlFor={inputId}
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

            {/* Input Wrapper */}
            <div className="relative">
              {Icon && (
                <Icon className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 w-5 h-5 text-stone-400 dark:text-stone-500" />
              )}

              {/* `ref` sits after the `{...field}` spread so it wins, but it
                  still calls `field.ref` — without that react-hook-form loses
                  the element and `setFocus` / touched state break. */}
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
                id={inputId}
                aria-invalid={fieldState.error ? true : undefined}
                aria-describedby={fieldState.error ? `${inputId}-error` : undefined}
                value={displayValue}
                onChange={handleChange}
                ref={(el) => {
                  field.ref(el);
                  inputRef.current = el;
                }}
                placeholder={placeholder}
                aria-required={requirement === "required"}
                className={`w-full py-2 px-3 ${Icon ? "ps-10" : ""} ${
                  type === "password" ? "pe-10" : ""
                }
                rounded-xl border border-stone-300 dark:border-white/10
                bg-white dark:bg-night-800
                text-sm text-stone-900 dark:text-stone-100
                transition motion-reduce:transition-none
                focus:outline-none focus:ring-2 focus:ring-ember-500 ${
                  fieldState.error ? "border-red-500" : ""
                }`}
              />

              {type === "password" && (
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-label={showPassword ? "پنهان کردن رمز" : "نمایش رمز"}
                  className="absolute end-3 top-1/2 -translate-y-1/2 text-stone-500 hover:text-stone-700 dark:text-stone-400 dark:hover:text-stone-200 transition-colors"
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              )}
            </div>

            {fieldState.error && (
              <p id={`${inputId}-error`} className="text-red-500 text-sm">
                {fieldState.error.message}
              </p>
            )}
          </div>
        );
      }}
    />
  );
}
