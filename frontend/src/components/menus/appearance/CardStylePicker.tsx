"use client";

import { LayoutGrid, List, RotateCcw, Rows3, type LucideIcon } from "lucide-react";
import {
  MENU_CARD_STYLE_OPTIONS,
  menuCardStyleMeta,
  type MenuCardStyleId,
} from "@/features/menu/appearance";
import { cn } from "@/libs/utils";

const CARD_STYLE_ICONS: Record<MenuCardStyleId, LucideIcon> = {
  list: List,
  grid: LayoutGrid,
  compact: Rows3,
};

interface CardStylePickerProps {
  value: MenuCardStyleId;
  /** True while the menu follows the theme's own layout. */
  isDefault?: boolean;
  /** `null` asks the backend to clear the override (the `auto` sentinel). */
  onChange: (style: MenuCardStyleId | null) => void;
  compact?: boolean;
}

/** How an item is drawn on the public menu, with the selected style explained. */
export function CardStylePicker({
  value,
  isDefault = false,
  onChange,
  compact = false,
}: CardStylePickerProps) {
  const selected = menuCardStyleMeta(value);
  const optionClass = (active: boolean) =>
    cn(
      "inline-flex min-h-11 min-w-0 flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl border px-3 py-2 text-sm transition-all motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500 sm:flex-none",
      active
        ? "border-ember-500 bg-ember-500/5 font-medium text-stone-900 ring-2 ring-ember-500/30 dark:bg-ember-500/10 dark:text-stone-100"
        : "border-stone-200 bg-white text-stone-700 hover:border-ember-500/60 dark:border-white/10 dark:bg-night-800 dark:text-stone-300"
    );

  return (
    <div className="min-w-0 space-y-2">
      <div
        role="group"
        aria-label="سبک نمایش آیتم‌ها"
        className="flex min-w-0 flex-wrap gap-2"
      >
        <button
          type="button"
          aria-pressed={isDefault}
          onClick={() => onChange(null)}
          title="چیدمان خود قالب؛ بدون انتخاب دستی"
          className={optionClass(isDefault)}
        >
          <RotateCcw size={16} aria-hidden="true" className="shrink-0" />
          <span className="truncate">پیش‌فرض قالب</span>
        </button>
        {MENU_CARD_STYLE_OPTIONS.map((style) => {
          const Icon = CARD_STYLE_ICONS[style.id];
          const active = !isDefault && style.id === value;
          return (
            <button
              key={style.id}
              type="button"
              aria-pressed={active}
              onClick={() => onChange(style.id)}
              title={style.description}
              className={optionClass(active)}
            >
              <Icon size={16} aria-hidden="true" className="shrink-0" />
              <span className="truncate">{style.label}</span>
            </button>
          );
        })}
      </div>
      {!compact && (
        <p className="text-xs leading-5 text-stone-500 dark:text-stone-400">
          {selected.description}
        </p>
      )}
    </div>
  );
}
