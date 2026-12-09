"use client";

import Link from "next/link";
import { Wallet } from "lucide-react";

export type RegisterOption = { _id: string; name?: string };

/**
 * The register assignment control shared by the create and edit staff forms.
 * It is a pill multi-select (not a `<select multiple>`) so it stays usable on
 * a 300px phone: every option is one tap, and the selected state is visible.
 */
export function RegisterPicker({
  registers,
  selected,
  onToggle,
  disabled = false,
}: {
  registers: RegisterOption[];
  selected: string[];
  onToggle: (id: string) => void;
  disabled?: boolean;
}) {
  if (registers.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-stone-300 dark:border-white/15 p-3 text-sm text-stone-600 dark:text-stone-300">
        هنوز صندوقی ساخته نشده است. برای اینکه کارمند بتواند شیفت باز کند،
        اول یک{" "}
        <Link
          href="/dashboard/cash-registers"
          className="text-ember-600 dark:text-ember-200 hover:underline transition-colors motion-reduce:transition-none"
        >
          صندوق بسازید
        </Link>
        .
      </div>
    );
  }

  return (
    <div className="flex flex-wrap gap-2">
      {registers.map((register) => {
        const active = selected.includes(register._id);
        return (
          <label
            key={register._id}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-9 rounded-full text-sm border transition motion-reduce:transition-none focus-within:ring-2 focus-within:ring-ember-500 ${
              disabled ? "opacity-60" : "cursor-pointer"
            } ${
              active
                ? "border-ember-500 bg-ember-500/10 dark:bg-ember-500/20 text-ember-700 dark:text-ember-200"
                : "border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-stone-600 dark:text-stone-300"
            }`}
          >
            <input
              type="checkbox"
              className="sr-only"
              checked={active}
              disabled={disabled}
              onChange={() => onToggle(register._id)}
            />
            <Wallet size={14} aria-hidden="true" />
            {register.name}
          </label>
        );
      })}
    </div>
  );
}
