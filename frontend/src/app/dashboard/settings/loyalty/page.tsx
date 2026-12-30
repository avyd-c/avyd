import { LoyaltyForm } from "@/features/loyalty/forms/LoyaltyForm";
import OwnerOnlySettings from "@/components/settings/OwnerOnlySettings";

/**
 * The owner's loyalty config (#324). The points themselves are per customer:
 * the customer 360 has the balance/ledger tab, because the only points read
 * the API exposes is `GET /customer/:id/points`.
 */
export default function LoyaltySettingsPage() {
  return (
    <OwnerOnlySettings>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-stone-900 dark:text-white">
            باشگاه مشتریان
          </h1>
          <p className="text-stone-500 dark:text-stone-400">
            امتیاز وفاداری مشتریان را تنظیم کنید؛ امتیازها هنگام تکمیل سفارش ثبت و
            در سفارش‌های پنل کارکنان خرج می‌شوند.
          </p>
        </div>
        <div className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-4 md:p-6 space-y-6">
          <LoyaltyForm />
        </div>
      </div>
    </OwnerOnlySettings>
  );
}
