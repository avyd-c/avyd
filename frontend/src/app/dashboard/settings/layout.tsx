import {
  User,
  Shield,
  Bell,
  Palette,
  CreditCard,
  Gift,
} from "lucide-react";
import SettingMenu from "./components/SettingMenu";

const links = [
  {
    href: "/dashboard/settings/profile",
    icon: <User />,
    label: "پروفایل",
    description: "ویرایش نام، ایمیل و اطلاعات شخصی",
    role: ["user", "admin"] as ("user" | "admin" | "employee")[],
  },
  {
    href: "/dashboard/settings/security",
    icon: <Shield />,
    label: "امنیت",
    description: "تغییر رمز عبور حساب کاربری",
    role: ["user", "admin"] as ("user" | "admin" | "employee")[],
  },
  {
    href: "/dashboard/settings/notifications",
    icon: <Bell />,
    label: "اعلان‌ها",
    description: "مدیریت اعلان‌های مرورگر",
  },
  {
    href: "/dashboard/settings/appearance",
    icon: <Palette />,
    label: "ظاهر",
    description: "انتخاب حالت نمایش برنامه",
  },
  {
    href: "/dashboard/settings/billing",
    icon: <CreditCard />,
    label: "صورت‌حساب",
    description: "مدیریت اشتراک و پرداخت‌ها",
    role: ["user", "admin"] as ("user" | "admin" | "employee")[],
  },
  {
    href: "/dashboard/settings/loyalty",
    icon: <Gift />,
    label: "باشگاه مشتریان",
    description: "امتیاز و تخفیف وفاداری مشتریان",
    role: ["user", "admin"] as ("user" | "admin" | "employee")[],
  },
];

const SettingsLayout = ({ children }: { children: React.ReactNode }) => {
  return (
    // Column below lg: the dashboard sidebar already owns the row, and stacking
    // the section menu above the content is what keeps this page usable on a
    // 300px screen. `min-w-0` stops a wide child from stretching the row.
    //
    // `h-full` is a real height, not a habit: `dashboard/layout.tsx` gives its
    // wrapper `h-full` inside the `overflow-y-auto` `main`, and
    // `dashboard/template.tsx` closes the chain, so this row is exactly the
    // viewport height and only the content column scrolls. The rail therefore
    // stays put beside a long form, which is what its own `sticky top-0`
    // promises. Content taller than the column still scrolls `main`.
    <div className="max-w-7xl mx-auto h-full min-h-0 flex flex-col lg:flex-row gap-2 lg:gap-6">
      <SettingMenu links={links} />
      <div
        data-shell-scroll="settings-content"
        className="flex-1 min-w-0 min-h-0 overflow-auto"
      >
        {children}
      </div>
    </div>
  );
};

export default SettingsLayout;
