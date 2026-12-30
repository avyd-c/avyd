// app/settings/appearance/page.tsx
"use client";

import { useEffect, useState } from "react";
import { useTheme } from "next-themes";
import { Sun, Moon, Monitor } from "lucide-react";
import {
  isThemeChoiceSelected,
  themeChoiceLabel,
  type ThemeChoice,
} from "./theme-choice";

const THEME_OPTIONS: { value: ThemeChoice; icon: typeof Sun }[] = [
  { value: "light", icon: Sun },
  { value: "dark", icon: Moon },
  { value: "system", icon: Monitor },
];

export default function AppearancePage() {
  // next-themes is the single source of truth: it persists the choice and
  // resolves `system` against the OS, so there is no local state to drift.
  // The provider reads localStorage on the first *client* render but renders
  // `undefined` on the server, so the theme is only trusted after mount —
  // otherwise the selected option would differ between server and client.
  const [mounted, setMounted] = useState(false);
  const { theme, resolvedTheme, setTheme: applyTheme } = useTheme();
  useEffect(() => setMounted(true), []);

  const currentTheme = mounted ? theme : undefined;
  const currentResolvedTheme = mounted ? resolvedTheme : undefined;

  return (
    <div className="space-y-6">
      {/* هدر */}
      <div>
        <h1 className="text-2xl font-bold text-stone-900 dark:text-white">
          ظاهر
        </h1>
        <p className="text-stone-500 dark:text-stone-400">
          حالت نمایش برنامه را به دلخواه تنظیم کنید.
        </p>
      </div>

      {/* انتخاب حالت نمایش */}
      <div className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-4 md:p-6 space-y-4">
        <h2 className="text-lg font-semibold flex items-center gap-2 text-stone-900 dark:text-stone-100">
          <Sun className="w-5 h-5 text-ember-600 dark:text-ember-200" /> حالت نمایش
        </h2>
        <div className="flex gap-3 flex-wrap">
          {THEME_OPTIONS.map(({ value, icon: Icon }) => {
            const selected = isThemeChoiceSelected(value, currentTheme);
            return (
              <button
                key={value}
                type="button"
                onClick={() => applyTheme(value)}
                aria-pressed={selected}
                className={`flex items-center gap-2 px-4 py-2 rounded-xl border cursor-pointer transition motion-reduce:transition-none text-stone-700 dark:text-stone-200 ${
                  selected
                    ? "border-ember-500 bg-ember-50 dark:bg-ember-500/10"
                    : "border-stone-300 dark:border-white/10"
                }`}
              >
                <Icon className="w-4 h-4" />{" "}
                {themeChoiceLabel(value, currentResolvedTheme)}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
