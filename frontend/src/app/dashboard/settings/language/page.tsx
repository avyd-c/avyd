// app/settings/language/page.tsx
"use client";

import { Globe } from "lucide-react";
import { Badge } from "@/components/Badge";

// The dashboard is Persian-only: there is no translation layer to switch to
// yet, so the list is informational and every option stays disabled. Nothing
// is selected, stored or applied until a second language actually ships.
const languages = [
  { code: "fa", label: "فارسی", current: true },
  { code: "en", label: "English", current: false },
];

export default function LanguagePage() {
  return (
    <div className="space-y-6">
      {/* هدر */}
      <div>
        <h1 className="text-2xl font-bold text-stone-900 dark:text-white">
          زبان
        </h1>
        <p className="text-stone-500 dark:text-stone-400 mt-1">
          زبان نمایش پنل کاربری.
        </p>
      </div>

      {/* وضعیت زبان */}
      <div className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-4 md:p-6 space-y-4">
        <h2 className="text-lg font-semibold flex items-center gap-2 flex-wrap text-stone-900 dark:text-stone-100">
          <Globe className="w-5 h-5 text-ember-600 dark:text-ember-200" /> زبان نمایش
          <Badge tone="neutral">زبان دوم به‌زودی</Badge>
        </h2>
        <div className="flex flex-col gap-3">
          {languages.map((lang) => (
            <label
              key={lang.code}
              className={`flex items-center gap-3 p-3 border rounded-xl transition motion-reduce:transition-none cursor-not-allowed ${
                lang.current
                  ? "border-ember-500 bg-ember-50 dark:bg-ember-500/10"
                  : "border-stone-200 dark:border-white/10 opacity-60"
              }`}
            >
              <input
                type="radio"
                name="language"
                value={lang.code}
                defaultChecked={lang.current}
                disabled
                className="accent-ember-500 disabled:cursor-not-allowed"
              />
              <span className="text-stone-800 dark:text-stone-100">
                {lang.label}
              </span>
              {lang.current ? (
                <Badge tone="success">فعال</Badge>
              ) : (
                <Badge tone="neutral">به‌زودی</Badge>
              )}
            </label>
          ))}
        </div>
        <p className="text-xs text-stone-500 dark:text-stone-400">
          پنل کاربری در حال حاضر فقط به فارسی ارائه می‌شود. پس از افزوده شدن
          زبان دوم، امکان انتخاب زبان نمایش فعال خواهد شد.
        </p>
      </div>
    </div>
  );
}
