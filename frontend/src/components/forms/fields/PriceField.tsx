"use client";
import { ForwardRefExoticComponent, RefAttributes } from "react";
import { Control } from "react-hook-form";
import { LucideProps } from "lucide-react";
import { InputField } from "./InputField";
import { formatGroupedInput, parseNumericInput } from "@/libs/price";

interface PriceFieldProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  control: Control<any>;
  name: string;
  /** Forwarded to `InputField`, so clicking the label focuses the price box. */
  id?: string;
  label?: string;
  /**
   * Marks the field as required (red asterisk + `aria-required`) or
   * optional (muted "(اختیاری)"). Omit for no marker at all.
   */
  requirement?: "required" | "optional";
  placeholder?: string;
  Icon?: ForwardRefExoticComponent<
    Omit<LucideProps, "ref"> & RefAttributes<SVGSVGElement>
  >;
}

/** Persian digits so the example reads like the rest of the Persian UI. */
const DEFAULT_PLACEHOLDER = "مثلا ۱۸۵٬۰۰۰";

/**
 * A تومان amount. Shows Latin digits and a Latin comma while the user types
 * (`dir="ltr"` — a grouped number is one of the numeric codes `AGENTS.md` §0.1
 * allows to be LTR) and hands react-hook-form a real `number`, so a grouped
 * string never reaches the multipart upload and `@IsNumber()`.
 *
 * For quantities use `NumericField` instead — it does not regroup.
 */
export function PriceField({
  control,
  name,
  id,
  label,
  requirement,
  placeholder = DEFAULT_PLACEHOLDER,
  Icon,
}: PriceFieldProps) {
  return (
    <InputField
      control={control}
      name={name}
      id={id}
      label={label}
      requirement={requirement}
      placeholder={placeholder}
      Icon={Icon}
      type="text"
      dir="ltr"
      // "decimal", not "numeric": a keypad offers the decimal point, and both
      // `formatGroupedInput` and `parseNumericInput` already read one.
      inputMode="decimal"
      formatValue={formatGroupedInput}
      parseValue={parseNumericInput}
    />
  );
}
