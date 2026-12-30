// app/settings/security/page.tsx
"use client";

import { Lock } from "lucide-react";
import { ChangePasswordForm } from "@/features/user/forms/ChangePasswordForm";
import OwnerOnlySettings from "@/components/settings/OwnerOnlySettings";

export default function SecurityPage() {
  return (
    <OwnerOnlySettings>
      <div className="space-y-6">
        {/* هدر */}
        <div>
          <h1 className="text-2xl font-bold text-stone-900 dark:text-white">
            امنیت
          </h1>
          <p className="text-stone-500 dark:text-stone-400">
            رمز عبور حساب خود را مدیریت کنید.
          </p>
        </div>

        {/* تغییر رمز عبور */}
        <div className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-4 md:p-6 space-y-4">
          <h2 className="text-lg font-semibold flex items-center gap-2 text-stone-900 dark:text-stone-100">
            <Lock className="w-5 h-5 text-ember-600 dark:text-ember-200" /> تغییر رمز عبور
          </h2>
          <ChangePasswordForm />
        </div>
      </div>
    </OwnerOnlySettings>
  );
}
