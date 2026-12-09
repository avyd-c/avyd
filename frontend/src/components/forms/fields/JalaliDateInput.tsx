"use client";

import { DatePicker } from "zaman";
import { cn } from "@/libs/utils";

interface JalaliDateInputProps {
  /** Gregorian ISO string, exactly as the reports API takes it. */
  value: string;
  /** Receives a local-noon ISO string for the picked Jalali day. */
  onChange: (iso: string) => void;
  label?: string;
  placeholder?: string;
  className?: string;
}

/** Parse an ISO value into a Date for the calendar. */
function toDate(value: string): Date | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/**
 * Store the picked Jalali day as a Gregorian ISO string at NOON local time,
 * so the backend's local calendar day never shifts across timezones. This is
 * the same rule `JalaliDateField` uses; it is duplicated here because that
 * component is react-hook-form-bound and this one is controlled.
 */
function toNoonISO(day: Date): string {
  return new Date(
    day.getFullYear(),
    day.getMonth(),
    day.getDate(),
    12
  ).toISOString();
}

/**
 * Controlled Jalali (Shamsi) date input for surfaces that are not inside a
 * react-hook-form. `zaman` renders the calendar in a portal; the shared
 * `globals.css` raises every portal above app modals.
 */
export function JalaliDateInput({
  value,
  onChange,
  label,
  placeholder,
  className,
}: JalaliDateInputProps) {
  return (
    <div className={cn("flex flex-col gap-1", className)}>
      {label && (
        <span className="text-sm font-medium text-stone-700 dark:text-stone-300">
          {label}
        </span>
      )}
      <DatePicker
        key={value || "empty"}
        locale="fa"
        direction="rtl"
        round="x2"
        accentColor="#6f4a32"
        defaultValue={toDate(value)}
        onChange={(event) => onChange(toNoonISO(event.value))}
        inputClass="w-full py-2 px-3 rounded-xl border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-900 dark:text-stone-100 transition motion-reduce:transition-none focus:outline-none focus:ring-2 focus:ring-ember-500"
        inputAttributes={{
          placeholder: placeholder ?? "انتخاب تاریخ",
          "aria-label": label ?? placeholder ?? "انتخاب تاریخ",
        }}
      />
    </div>
  );
}
