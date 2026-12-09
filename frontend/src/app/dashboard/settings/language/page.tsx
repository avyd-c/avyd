// app/settings/language/page.tsx
"use client";

import { useState } from "react";
import { Globe } from "lucide-react";
import { Badge } from "@/components/Badge";

const languages = [
  { code: "fa", label: "فارسی", available: true },
  { code: "en", label: "English", available: false },
];

export default function LanguagePage() {
  // The dashboard is Persian-by-design (no PublicStringsProvider is ever
  // mounted here) — only fa is selectable; other locales stay disabled
  // until a real translation layer lands.
  const [selectedLanguage, setSelectedLanguage] = useState("fa");

  return (
    <div className="space-y-6">
      {/* هدر */}
      <div>
        <h1 className="text-2xl font-bold text-stone-900 dark:text-white">
          زبان
        </h1>
        <p className="text-stone-500 dark:text-stone-400 mt-1">
          انتخاب زبان نمایش پنل کاربری.
        </p>
      </div>

      {/* انتخاب زبان */}
      <div className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-4 md:p-6 space-y-4">
        <h2 className="text-lg font-semibold flex items-center gap-2 text-stone-900 dark:text-stone-100">
          <Globe className="w-5 h-5 text-ember-600 dark:text-ember-200" /> زبان فعلی
        </h2>
        <div className="flex flex-col gap-3">
          {languages.map((lang) => (
            <label
              key={lang.code}
              className={`flex items-center gap-3 p-3 border rounded-xl transition motion-reduce:transition-none
              ${
                !lang.available
                  ? "border-stone-200 dark:border-white/10 opacity-60 cursor-not-allowed"
                  : selectedLanguage === lang.code
                    ? "border-ember-500 bg-ember-50 dark:bg-ember-500/10 cursor-pointer"
                    : "border-stone-200 dark:border-white/10 cursor-pointer"
              }`}
            >
              <input
                type="radio"
                name="language"
                value={lang.code}
                checked={selectedLanguage === lang.code}
                disabled={!lang.available}
                onChange={() => setSelectedLanguage(lang.code)}
                className="accent-ember-500 disabled:cursor-not-allowed"
              />
              <span className="text-stone-800 dark:text-stone-100">
                {lang.label}
              </span>
              {!lang.available && <Badge tone="neutral">به‌زودی</Badge>}
            </label>
          ))}
        </div>
        <p className="text-xs text-stone-500 dark:text-stone-400">
          فعلاً فقط فارسی پشتیبانی می‌شود؛ انتخاب شما به‌صورت خودکار فعال است.
        </p>
      </div>
    </div>
  );
}
