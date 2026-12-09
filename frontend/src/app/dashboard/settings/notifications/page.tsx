// app/settings/notifications/page.tsx
"use client";

import Link from "next/link";
import { Bell, Mail, MessageSquare, Smartphone } from "lucide-react";

const comingSoonItems = [
  "ایمیل",
  "پیامک",
  "سفارش جدید",
  "پیام جدید از مشتری",
  "به‌روزرسانی سیستم",
];

export default function NotificationsPage() {
  return (
    <div className="space-y-6">
      {/* هدر */}
      <div>
        <h1 className="text-2xl font-bold text-stone-900 dark:text-white">
          اعلان‌ها
        </h1>
        <p className="text-stone-500 dark:text-stone-400">
          تنظیم کنید که چه اعلان‌هایی و از چه طریقی دریافت کنید.
        </p>
      </div>

      {/* اعلان مرورگر — کنترل واقعی در صفحهٔ سفارش‌ها */}
      <div className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-4 md:p-6 space-y-4">
        <h2 className="text-lg font-semibold flex items-center gap-2 text-stone-900 dark:text-stone-100">
          <Bell className="w-5 h-5 text-ember-600 dark:text-ember-200" /> اعلان مرورگر
        </h2>
        <p className="text-stone-500 dark:text-stone-400 text-sm">
          فعال‌سازی اعلان‌های مرورگر (Web Push) از صفحهٔ سفارش‌ها انجام می‌شود.
        </p>
        <Link
          href="/dashboard/orders"
          className="inline-flex items-center justify-center rounded-xl font-medium transition-all active:scale-[0.97] motion-reduce:active:scale-100 focus:outline-none focus:ring-2 focus:ring-ember-500/50 px-5 py-2 text-base bg-ember-500 hover:bg-ember-600 text-white shadow-sm"
        >
          رفتن به صفحهٔ سفارش‌ها
        </Link>
      </div>

      {/* کانال‌ها و انواع اعلان — به‌زودی */}
      <div className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-4 md:p-6 space-y-4">
        <h2 className="text-lg font-semibold flex items-center gap-2 text-stone-900 dark:text-stone-100">
          <Smartphone className="w-5 h-5 text-stone-500 dark:text-stone-400" />{" "}
          روش‌ها و انواع اعلان
          <span className="text-xs font-medium px-2 py-1 rounded-full bg-stone-100 dark:bg-white/10 text-stone-500 dark:text-stone-400">
            به‌زودی
          </span>
        </h2>
        <ul className="space-y-3">
          {comingSoonItems.map((item) => (
            <li
              key={item}
              className="flex items-center justify-between gap-3 flex-wrap text-stone-700 dark:text-stone-200"
            >
              <span className="flex items-center gap-2">
                {item === "ایمیل" ? (
                  <Mail className="w-5 h-5 text-stone-500 dark:text-stone-400" />
                ) : item === "پیامک" ? (
                  <MessageSquare className="w-5 h-5 text-stone-500 dark:text-stone-400" />
                ) : (
                  <Bell className="w-4 h-4 text-stone-500 dark:text-stone-400" />
                )}
                {item}
              </span>
              <span className="text-xs font-medium px-2 py-1 rounded-full bg-stone-100 dark:bg-white/10 text-stone-500 dark:text-stone-400">
                به‌زودی
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
