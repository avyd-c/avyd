"use client";

import { Check } from "lucide-react";
import {
  MENU_THEME_OPTIONS,
  type MenuThemeId,
} from "@/features/menu/themes";
import { cn } from "@/libs/utils";

interface ThemeGalleryProps {
  value: MenuThemeId;
  onChange: (theme: MenuThemeId) => void;
  /** Smaller tiles for the dense edit-page form. */
  compact?: boolean;
  label?: string;
}

/**
 * The one theme picker: a radio group of live mini menus.
 *
 * Each tile paints itself from the theme's own `preview` palette with inline
 * styles — the restaurant-facing colours are user-facing data, not dashboard
 * DS tokens, so no `bg-*` utility is invented for them. The dashboard chrome
 * around the tile (border, label, selected state) stays on the DS.
 */
export function ThemeGallery({
  value,
  onChange,
  compact = false,
  label = "قالب منو",
}: ThemeGalleryProps) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3"
    >
      {MENU_THEME_OPTIONS.map((theme) => {
        const selected = value === theme.id;
        return (
          <button
            key={theme.id}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(theme.id)}
            className={cn(
              "group flex min-h-11 w-full min-w-0 cursor-pointer flex-col gap-2 rounded-xl border-2 p-2 text-start transition-all motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500",
              selected
                ? "border-ember-500 bg-ember-500/5 dark:bg-ember-500/10"
                : "border-stone-200 bg-white hover:border-ember-500/60 dark:border-white/10 dark:bg-night-800"
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                "relative block w-full overflow-hidden rounded-lg",
                compact ? "h-12" : "h-20"
              )}
              style={{ backgroundColor: theme.preview.background }}
            >
              <span className="absolute inset-0 flex flex-col gap-1 p-1.5">
                <span className="flex items-center justify-between gap-1">
                  <span
                    className="h-1.5 w-8 rounded-full"
                    style={{
                      backgroundColor: theme.preview.text,
                      opacity: 0.65,
                    }}
                  />
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: theme.preview.accent }}
                  />
                </span>
                <span className="mt-auto flex gap-1">
                  <span
                    className="h-4 flex-1 rounded"
                    style={{ backgroundColor: theme.preview.surface }}
                  />
                  <span
                    className="h-4 flex-1 rounded"
                    style={{ backgroundColor: theme.preview.surface }}
                  />
                </span>
                <span className="flex gap-1">
                  <span
                    className="h-1 flex-1 rounded-full"
                    style={{
                      backgroundColor: theme.preview.text,
                      opacity: 0.25,
                    }}
                  />
                  <span
                    className="h-1 w-4 rounded-full"
                    style={{ backgroundColor: theme.preview.accent }}
                  />
                </span>
              </span>
            </span>

            <span className="flex w-full min-w-0 items-start justify-between gap-1">
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold text-stone-900 dark:text-stone-100">
                  {theme.label}
                </span>
                {!compact && (
                  <span className="mt-0.5 block text-xs leading-5 text-stone-500 dark:text-stone-400">
                    {theme.description}
                  </span>
                )}
              </span>
              {selected && (
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-ember-500 text-white">
                  <Check size={12} aria-hidden="true" />
                </span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}
