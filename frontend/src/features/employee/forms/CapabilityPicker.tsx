"use client";

import { useId } from "react";
import { ShieldCheck } from "lucide-react";
import {
  CAPABILITY_GROUPS,
  capabilitiesToSelection,
  type EmployeeCapability,
} from "../capabilities";

/**
 * The capability grant control shared by the create and edit staff forms
 * (#259). One native checkbox per scope, grouped under a Persian resource
 * heading in a `<fieldset>`/`<legend>`: keyboard and screen-reader semantics
 * come from the platform, and every row stays a ≥ 36px touch target on a
 * 300px phone.
 *
 * Controlled like `RegisterPicker` (`selected` + `onToggle`) so the form's
 * `permissions` field stays the single source of truth.
 */
export function CapabilityPicker({
  selected,
  onToggle,
  disabled = false,
}: {
  selected: readonly string[];
  onToggle: (code: EmployeeCapability) => void;
  disabled?: boolean;
}) {
  const groupId = useId();
  const selection = capabilitiesToSelection(selected);

  return (
    <div className="space-y-3">
      {CAPABILITY_GROUPS.map((group) => (
        <fieldset
          key={group.resource}
          disabled={disabled}
          className={`rounded-xl border border-stone-200 dark:border-white/10 p-3 ${
            disabled ? "opacity-60" : ""
          }`}
        >
          <legend className="px-1 text-sm font-medium text-stone-700 dark:text-stone-300">
            {group.label}
          </legend>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
            {group.capabilities.map((capability) => {
              const id = `${groupId}-${capability.code}`;
              const checked = selection[capability.code] === true;
              return (
                <label
                  key={capability.code}
                  htmlFor={id}
                  className={`flex items-start gap-2 rounded-lg p-2 min-h-9 transition-colors motion-reduce:transition-none focus-within:ring-2 focus-within:ring-ember-500 ${
                    disabled
                      ? "cursor-not-allowed"
                      : "cursor-pointer hover:bg-stone-100 dark:hover:bg-white/5"
                  }`}
                >
                  <input
                    id={id}
                    type="checkbox"
                    checked={checked}
                    disabled={disabled}
                    onChange={() => onToggle(capability.code)}
                    className="mt-0.5 h-4 w-4 shrink-0 rounded accent-ember-500 cursor-pointer disabled:cursor-not-allowed"
                  />
                  <span className="min-w-0">
                    <span className="block text-sm text-stone-800 dark:text-stone-100">
                      {capability.label}
                    </span>
                    <span className="block text-xs text-stone-500 dark:text-stone-400">
                      {capability.description}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
      ))}
      <p className="flex items-start gap-1.5 text-xs text-stone-500 dark:text-stone-400">
        <ShieldCheck size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
        بدون انتخاب هیچ دسترسی، کارمند فقط می‌تواند وارد شود و به بخش‌های
        مدیریتی دسترسی ندارد.
      </p>
    </div>
  );
}
