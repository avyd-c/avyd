"use client";
import { ForwardRefExoticComponent, RefAttributes } from "react";
import { Control } from "react-hook-form";
import { LucideProps } from "lucide-react";
import { InputField } from "./InputField";
import { parseNumericInput } from "@/libs/price";

interface NumericFieldProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  control: Control<any>;
  name: string;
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

/**
 * A count, a stock level, a quantity — any number that is not money. Same LTR
 * numeric control as `PriceField`, but it does **not** regroup while typing, so
 * a quantity of 10 stays "10" instead of picking up a comma. Nothing is shown
 * as a placeholder unless the caller passes one.
 *
 * Still hands react-hook-form a real `number`, so an inventory quantity reaches
 * the API as a number and not as a string.
 */
export function NumericField({
  control,
  name,
  label,
  requirement,
  placeholder,
  Icon,
}: NumericFieldProps) {
  return (
    <InputField
      control={control}
      name={name}
      label={label}
      requirement={requirement}
      placeholder={placeholder}
      Icon={Icon}
      type="text"
      dir="ltr"
      inputMode="numeric"
      parseValue={parseNumericInput}
    />
  );
}
