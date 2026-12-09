// app/settings/security/page.tsx
"use client";

import { Lock, ShieldCheck } from "lucide-react";
import { ChangePasswordForm } from "@/features/user/forms/ChangePasswordForm";

export default function SecurityPage() {
  return (
    <div className="space-y-6">
      {/* هدر */}
      <div>
        <h1 className="text-2xl font-bold text-stone-900 dark:text-white">
          امنیت
        </h1>
        <p className="text-stone-500 dark:text-stone-400">
          حساب خود را با ابزارهای امنیتی زیر محافظت کنید.
        </p>
      </div>

      {/* تغییر رمز عبور */}
      <div className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-4 md:p-6 space-y-4">
        <h2 className="text-lg font-semibold flex items-center gap-2 text-stone-900 dark:text-stone-100">
          <Lock className="w-5 h-5 text-ember-600 dark:text-ember-200" /> تغییر رمز عبور
        </h2>
        <ChangePasswordForm />
      </div>

      {/* احراز هویت دو مرحله‌ای — بک‌اند ندارد، پس فقط اطلاع‌رسانی */}
      <div className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-4 md:p-6 space-y-4">
        <h2 className="text-lg font-semibold flex items-center gap-2 text-stone-900 dark:text-stone-100">
          <ShieldCheck className="w-5 h-5 text-green-500 dark:text-green-400" /> احراز هویت دو
          مرحله‌ای
          <span className="text-xs font-medium px-2 py-1 rounded-full bg-stone-100 dark:bg-white/10 text-stone-500 dark:text-stone-400">
            به‌زودی
          </span>
        </h2>
        <p className="text-stone-500 dark:text-stone-400 text-sm">
          ورود دومرحله‌ای هنوز فعال نیست. پس از فعال‌سازی، در هر ورود علاوه بر
          رمز عبور یک کد یکبارمصرف هم لازم خواهد بود.
        </p>
      </div>
    </div>
  );
}
