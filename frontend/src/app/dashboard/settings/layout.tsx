import {
  User,
  Shield,
  Bell,
  Palette,
  CreditCard,
  Globe,
  Gift,
} from "lucide-react";
import SettingMenu from "./components/SettingMenu";

const links = [
  {
    href: "/dashboard/settings/profile",
    icon: <User />,
    label: "پروفایل",
    description: "ویرایش نام، ایمیل و اطلاعات شخصی",
  },
  {
    href: "/dashboard/settings/security",
    icon: <Shield />,
    label: "امنیت",
    description: "مدیریت رمز عبور و احراز هویت دو مرحله‌ای",
  },
  {
    href: "/dashboard/settings/notifications",
    icon: <Bell />,
    label: "اعلان‌ها",
    description: "تنظیم نحوه دریافت اطلاع‌رسانی‌ها",
  },
  {
    href: "/dashboard/settings/appearance",
    icon: <Palette />,
    label: "ظاهر",
    description: "انتخاب تم و رنگ‌بندی برنامه",
  },
  {
    href: "/dashboard/settings/billing",
    icon: <CreditCard />,
    label: "صورت‌حساب",
    description: "مدیریت اشتراک و پرداخت‌ها",
  },
  {
    href: "/dashboard/settings/loyalty",
    icon: <Gift />,
    label: "باشگاه مشتریان",
    description: "امتیاز و تخفیف وفاداری مشتریان",
  },
  {
    href: "/dashboard/settings/language",
    icon: <Globe />,
    label: "زبان",
    description: "انتخاب زبان نمایش برنامه",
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
      <div className="flex-1 min-w-0 min-h-0 overflow-auto">{children}</div>
    </div>
  );
};

export default SettingsLayout;
