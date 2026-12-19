"use client";

import { Check, Palette } from "lucide-react";
import {
  MENU_ACCENT_OPTIONS,
  type MenuAccentId,
} from "@/features/menu/appearance";
import { cn } from "@/libs/utils";

interface AccentPickerProps {
  /** The resolved accent (explicit pick, else the theme default). */
  value: MenuAccentId;
  /**
   * True while the menu follows the theme's own accent. The reset chip is then
   * the selected control and no swatch is, so "following" and "picked this
   * colour on purpose" never look the same.
   */
  isDefault?: boolean;
  /** `null` asks the backend to clear the override (the `auto` sentinel). */
  onChange: (accent: MenuAccentId | null) => void;
  compact?: boolean;
  label?: string;
}

/**
 * Accent swatches as a pressed-button group: one colour dot and its Persian
 * label each, plus a leading «پیش‌فرض قالب» chip that clears an override.
 */
export function AccentPicker({
  value,
  isDefault = false,
  onChange,
  compact = false,
  label = "رنگ اصلی منو",
}: AccentPickerProps) {
  const chip = (active: boolean) =>
    cn(
      "inline-flex min-h-11 min-w-0 cursor-pointer items-center gap-2 rounded-xl border px-2.5 py-2 text-sm transition-all motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500",
      active
        ? "border-ember-500 bg-ember-500/5 font-medium text-stone-900 ring-2 ring-ember-500/30 dark:bg-ember-500/10 dark:text-stone-100"
        : "border-stone-200 bg-white text-stone-700 hover:border-ember-500/60 dark:border-white/10 dark:bg-night-800 dark:text-stone-300"
    );

  return (
    <div role="group" aria-label={label} className="flex min-w-0 flex-wrap gap-2">
      <button
        type="button"
        aria-pressed={isDefault}
        onClick={() => onChange(null)}
        title="رنگ خود قالب؛ بدون انتخاب دستی"
        className={chip(isDefault)}
      >
        <span
          aria-hidden="true"
          className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-dashed border-stone-400 text-stone-500 dark:border-white/30 dark:text-stone-400"
        >
          <Palette size={11} />
        </span>
        <span className={cn("truncate", compact && "text-xs")}>
          پیش‌فرض قالب
        </span>
      </button>
      {MENU_ACCENT_OPTIONS.map((accent) => {
        const selected = !isDefault && value === accent.id;
        return (
          <button
            key={accent.id}
            type="button"
            aria-pressed={selected}
            onClick={() => onChange(accent.id)}
            title={accent.description}
            className={chip(selected)}
          >
            <span
              aria-hidden="true"
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-black/10 dark:border-white/20"
              style={{ backgroundColor: accent.hex }}
            >
              {selected && (
                <Check
                  size={12}
                  style={{ color: accent.onHex }}
                  aria-hidden="true"
                />
              )}
            </span>
            <span className={cn("truncate", compact && "text-xs")}>
              {accent.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}
