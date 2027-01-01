import type { LucideIcon } from "lucide-react";
import {
  Users,
  CreditCard,
  Layers,
  Ticket,
  BarChart3,
  BotMessageSquare,
  FileText,
  Settings,
  LayoutDashboard,
  ScrollText,
} from "lucide-react";

export interface AdminNavLink {
  href: string;
  label: string;
  description: string;
  section: string;
  icon: LucideIcon;
}

/**
 * The admin links. Icons follow admin/AGENTS.md rule 9 —
 * reuse the icon the frontend admin already uses for each concept.
 */
export const ADMIN_LINKS: AdminNavLink[] = [
  {
    href: "/dashboard",
    label: "داشبورد",
    description: "نمای کلی و آمار سریع",
    section: "مدیریت",
    icon: LayoutDashboard,
  },
  {
    href: "/users",
    label: "کاربران",
    description: "مدیریت کاربران و دسترسی‌ها",
    section: "مدیریت",
    icon: Users,
  },
  {
    href: "/coupons",
    label: "کدهای تخفیف",
    description: "مدیریت کوپن‌های تخفیف",
    section: "مدیریت",
    icon: Ticket,
  },
  {
    href: "/subscriptions",
    label: "اشتراک‌ها",
    description: "مدیریت اشتراک‌های کاربران",
    section: "اشتراک",
    icon: CreditCard,
  },
  {
    href: "/plans",
    label: "پلن‌ها",
    description: "مدیریت پلن‌های اشتراک",
    section: "اشتراک",
    icon: Layers,
  },
  {
    href: "/analytics",
    label: "گزارش‌ها",
    description: "آمار و گزارش‌های سیستم",
    section: "سیستم",
    icon: BarChart3,
  },
  {
    href: "/audit",
    label: "لاگ حسابرسی",
    description: "رویدادهای ثبت‌شده سیستم",
    section: "سیستم",
    icon: ScrollText,
  },
  {
    href: "/assistant-metrics",
    label: "کیفیت دستیار",
    description: "مصرف، تأخیر و خطای مستندسازی دستیار",
    section: "سیستم",
    icon: BotMessageSquare,
  },
  {
    href: "/content",
    label: "وبلاگ",
    description: "مدیریت مقالات و محتوای وبلاگ",
    section: "سیستم",
    icon: FileText,
  },
  {
    href: "/settings",
    label: "تنظیمات",
    description: "تنظیمات کلی سیستم",
    section: "سیستم",
    icon: Settings,
  },
];
