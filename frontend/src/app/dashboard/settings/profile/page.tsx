import { BusinessForm, ProfileForm } from "@/features/user/forms";
import OwnerOnlySettings from "@/components/settings/OwnerOnlySettings";

export default function ProfilePage() {
  return (
    <OwnerOnlySettings>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-stone-900 dark:text-white">
            پروفایل
          </h1>
          <p className="text-stone-500 dark:text-stone-400">
            اطلاعات خود را به‌روز کنید تا حساب شما همیشه به‌روز باشد.
          </p>
        </div>
        <div className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-4 md:p-6 space-y-6">
          <ProfileForm />
        </div>
        <div className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-4 md:p-6 space-y-6">
          <h2 className="text-lg font-semibold text-stone-900 dark:text-stone-100">
            اطلاعات کسب‌وکار
          </h2>
          <BusinessForm />
        </div>
      </div>
    </OwnerOnlySettings>
  );
}
