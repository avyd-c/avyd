// app/settings/appearance/page.tsx
"use client";

import { useState } from "react";
import { useTheme } from "next-themes";
import { Palette, Sun, Moon, Monitor } from "lucide-react";
import { Badge } from "@/components/Badge";

type AccentSwatch = {
  label: string;
  value: string;
  foreground: string;
};

// پالت کافه: اسپرسو به‌عنوان رنگ برند، کارامل/لاته و تراکوتا به‌عنوان رنگ‌های مکمل.
const ACCENT_SWATCHES: AccentSwatch[] = [
  { label: "اسپرسو", value: "#6f4a32", foreground: "#ffffff" },
  { label: "کارامل", value: "#b98045", foreground: "#2b1b13" },
  { label: "لاته", value: "#d8c4ac", foreground: "#2b1b13" },
  { label: "تراکوتا", value: "#a85a3c", foreground: "#ffffff" },
];
const DEFAULT_ACCENT = ACCENT_SWATCHES[0];

export default function AppearancePage() {
  // Theme applies instantly through next-themes (which persists it) — there
  // is no separate save step. Accent is a live preview only for now; its
  // persistence has no application mechanism yet.
  const { setTheme: applyTheme } = useTheme();
  const [theme, setTheme] = useState<"light" | "dark" | "system">("system");
  const [accent, setAccent] = useState<AccentSwatch>(DEFAULT_ACCENT);

  const pickTheme = (value: "light" | "dark" | "system") => {
    setTheme(value);
    applyTheme(value);
  };

  return (
    <div className="space-y-6">
      {/* هدر */}
      <div>
        <h1 className="text-2xl font-bold text-stone-900 dark:text-white">
          ظاهر
        </h1>
        <p className="text-stone-500 dark:text-stone-400">
          حالت نمایش و رنگ اصلی برنامه را به دلخواه تنظیم کنید.
        </p>
      </div>

      {/* انتخاب حالت نمایش */}
      <div className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-4 md:p-6 space-y-4">
        <h2 className="text-lg font-semibold flex items-center gap-2 text-stone-900 dark:text-stone-100">
          <Sun className="w-5 h-5 text-ember-600 dark:text-ember-200" /> حالت نمایش
        </h2>
        <div className="flex gap-3 flex-wrap">
          <button
            onClick={() => pickTheme("light")}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl border cursor-pointer transition motion-reduce:transition-none text-stone-700 dark:text-stone-200 ${
              theme === "light"
                ? "border-ember-500 bg-ember-50 dark:bg-ember-500/10"
                : "border-stone-300 dark:border-white/10"
            }`}
          >
            <Sun className="w-4 h-4" /> روشن
          </button>
          <button
            onClick={() => pickTheme("dark")}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl border cursor-pointer transition motion-reduce:transition-none text-stone-700 dark:text-stone-200 ${
              theme === "dark"
                ? "border-ember-500 bg-ember-50 dark:bg-ember-500/10"
                : "border-stone-300 dark:border-white/10"
            }`}
          >
            <Moon className="w-4 h-4" /> تاریک
          </button>
          <button
            onClick={() => pickTheme("system")}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl border cursor-pointer transition motion-reduce:transition-none text-stone-700 dark:text-stone-200 ${
              theme === "system"
                ? "border-ember-500 bg-ember-50 dark:bg-ember-500/10"
                : "border-stone-300 dark:border-white/10"
            }`}
          >
            <Monitor className="w-4 h-4" /> خودکار
          </button>
        </div>
      </div>

      {/* انتخاب رنگ اصلی */}
      <div className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-4 md:p-6 space-y-4">
        <h2 className="text-lg font-semibold flex items-center gap-2 text-stone-900 dark:text-stone-100">
          <Palette className="w-5 h-5 text-ember-600 dark:text-ember-200" /> رنگ اصلی
          <Badge tone="neutral">به‌زودی</Badge>
        </h2>
        <div className="flex gap-3 flex-wrap">
          {ACCENT_SWATCHES.map((swatch) => (
            <button
              key={swatch.value}
              onClick={() => setAccent(swatch)}
              aria-label={`انتخاب رنگ ${swatch.label}`}
              title={swatch.label}
              className={`w-10 h-10 rounded-full border-2 cursor-pointer transition motion-reduce:transition-none ${
                accent.value === swatch.value
                  ? "border-stone-800 dark:border-white"
                  : "border-transparent"
              }`}
              style={{ backgroundColor: swatch.value }}
            />
          ))}
        </div>
      </div>

      {/* پیش‌نمایش زنده */}
      <div className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-4 md:p-6">
        <h3 className="text-sm text-stone-500 dark:text-stone-400 mb-3">
          پیش‌نمایش
        </h3>
        <div
          className="p-4 rounded-xl"
          style={{ backgroundColor: accent.value, color: accent.foreground }}
        >
          این متن نمونه‌ای از رنگ اصلی انتخاب‌شده است.
        </div>
        <p className="mt-3 text-xs text-stone-500 dark:text-stone-400">
          تم انتخاب‌شده به‌صورت خودکار اعمال و ذخیره می‌شود؛ ذخیره‌سازی رنگ
          اصلی به‌زودی فعال می‌شود.
        </p>
      </div>
    </div>
  );
}
