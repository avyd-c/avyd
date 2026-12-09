"use client";
import { Control, Controller } from "react-hook-form";
import { DatePicker } from "zaman";

interface JalaliDateFieldProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  control: Control<any>;
  name: string;
  label?: string;
  placeholder?: string;
}

/** Parse an ISO value coming from the form into a Date for the calendar. */
function toDate(value: unknown): Date | undefined {
  if (!value || typeof value !== "string") return undefined;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

/**
 * Store the picked Jalali day as a Gregorian ISO string (noon local time,
 * so the day never shifts across timezones). Backend accepts ISO strings.
 */
function toNoonISO(day: Date): string {
  const atNoon = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 12);
  return atNoon.toISOString();
}

/**
 * Jalali (Shamsi) date picker shared by every form. Displays and picks
 * dates in the Jalali calendar; the form value stays a Gregorian ISO string.
 */
export function JalaliDateField({
  control,
  name,
  label,
  placeholder,
}: JalaliDateFieldProps) {
  return (
    <Controller
      name={name}
      control={control}
      render={({ field, fieldState }) => (
        <div className="flex flex-col space-y-1">
          {label && (
            <label className="text-sm font-medium text-stone-700 dark:text-stone-300">
              {label}
            </label>
          )}
          <DatePicker
            key={field.value ? String(field.value) : "empty"}
            locale="fa"
            direction="rtl"
            round="x2"
            accentColor="#6f4a32"
            defaultValue={toDate(field.value)}
            onChange={(e) => field.onChange(toNoonISO(e.value))}
            inputClass={`w-full py-2 px-3 rounded-xl border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-900 dark:text-stone-100 transition motion-reduce:transition-none focus:outline-none focus:ring-2 focus:ring-ember-500 ${
              fieldState.error ? "border-red-500" : ""
            }`}
            inputAttributes={{ placeholder: placeholder ?? "انتخاب تاریخ" }}
          />
          {fieldState.error && (
            <p className="text-red-500 text-sm">{fieldState.error.message}</p>
          )}
        </div>
      )}
    />
  );
}
