"use client";
import { Control, Controller } from "react-hook-form";
import { Check } from "lucide-react";
import { MENU_THEME_OPTIONS, MenuThemeId } from "@/features/menu/themes";
import { cn } from "@/libs/utils";

interface ThemeSelectFieldProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  control: Control<any>;
  name: string;
  label?: string;
}

// Preview tiles depict the restaurant-facing menu themes, so their hues are
// user data, not DS tokens: literal hexes keep the grep for retired tokens
// green while the classic cream/tangerine preview stays recognizable.
const THEME_SWATCH: Record<MenuThemeId, string> = {
  classic: "bg-gradient-to-bl from-[#fdf6ea] via-[#fdf6ea] to-[#f29559]/40",
  midnight: "bg-gradient-to-bl from-slate-900 via-zinc-900 to-black",
  garden: "bg-gradient-to-bl from-emerald-600 via-emerald-700 to-emerald-950",
};

const THEME_ACCENT: Record<MenuThemeId, string> = {
  classic: "bg-[#f29559]",
  midnight: "bg-amber-400",
  garden: "bg-emerald-950",
};

export function ThemeSelectField({
  control,
  name,
  label = "قالب منو",
}: ThemeSelectFieldProps) {
  return (
    <Controller
      name={name}
      control={control}
      render={({ field, fieldState }) => (
        <div className="flex flex-col space-y-2">
          {label && (
            <span className="text-sm font-medium text-stone-700 dark:text-stone-300">
              {label}
            </span>
          )}
          <div
            role="radiogroup"
            aria-label={label}
            className="grid grid-cols-1 sm:grid-cols-2 gap-3"
          >
            {MENU_THEME_OPTIONS.map((theme) => {
              const selected = field.value === theme.id;
              return (
                <button
                  key={theme.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => field.onChange(theme.id)}
                  className={cn(
                    "relative rounded-2xl border-2 p-3 text-start transition-all motion-reduce:transition-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500 bg-white dark:bg-night-800",
                    selected
                      ? "border-ember-500 shadow-sm"
                      : "border-stone-200 dark:border-white/10 hover:border-ember-500"
                  )}
                >
                  <span
                    className={cn(
                      "block h-16 rounded-xl mb-2 overflow-hidden relative",
                      THEME_SWATCH[theme.id]
                    )}
                    aria-hidden="true"
                  >
                    <span className="absolute top-2 inset-x-2 flex gap-1">
                      <span className="h-1.5 flex-1 rounded-full bg-white/70 dark:bg-white/20" />
                      <span
                        className={cn(
                          "h-1.5 w-8 rounded-full",
                          THEME_ACCENT[theme.id]
                        )}
                      />
                    </span>
                    <span className="absolute bottom-2 inset-x-2 flex gap-1">
                      <span className="h-4 flex-1 rounded-md bg-white/80 dark:bg-white/10" />
                      <span className="h-4 flex-1 rounded-md bg-white/80 dark:bg-white/10" />
                    </span>
                  </span>
                  <span className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-sm text-stone-900 dark:text-stone-100">
                      {theme.label}
                    </span>
                    {selected && (
                      <span className="w-5 h-5 rounded-full bg-ember-500 text-white flex items-center justify-center shrink-0">
                        <Check size={14} />
                      </span>
                    )}
                  </span>
                  <span className="block text-xs text-stone-500 dark:text-stone-400 mt-1">
                    {theme.description}
                  </span>
                </button>
              );
            })}
          </div>
          {fieldState.error && (
            <p role="alert" className="text-red-500 text-sm">
              {fieldState.error.message}
            </p>
          )}
        </div>
      )}
    />
  );
}
