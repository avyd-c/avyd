import { Metadata } from "next";
import Sidebar from "../../components/dashboard/Sidebar";
import DashboardHeader from "../../components/dashboard/DashboardHeader";
import MobileTabBar from "../../components/dashboard/MobileTabBar";
import {
  Armchair,
  Bell,
  Building2,
  CalendarDays,
  ChefHat,
  ClipboardList,
  Contact,
  CookingPot,
  CreditCard,
  FileText,
  Home,
  ImagePlus,
  MenuSquare,
  MessageSquare,
  Package,
  PlusCircle,
  Receipt,
  Settings,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Star,
  Users,
  Wallet,
  Clock,
} from "lucide-react";
import Auth from "@/hooks/Auth";
import { JSX } from "react";
import { UserType } from "@/store/user/userSlice";
import type { EmployeeCapability } from "@/features/employee/capabilities";
import { noindexMetadata } from "@/features/seo/policy";

export const metadata: Metadata = noindexMetadata({
  title: "داشبورد",
  description: "منوی دیجیتال آوید",
  follow: false,
});

const links: {
  href: string;
  icon: JSX.Element;
  label: string;
  description: string;
  section: string;
  featured?: boolean;
  role?: UserType["role"][];
  capability?: EmployeeCapability;
}[] = [
  {
    href: "/dashboard",
    icon: <Home />,
    label: "داشبورد من",
    description: "نمای کلی کسب‌وکارت در یک نگاه",
    section: "اصلی",
  },
  {
    href: "/dashboard/assistant",
    icon: <Sparkles />,
    label: "دستیار هوشمند",
    description: "گزارش بگیر یا تغییرات را با یک تأیید انجام بده",
    section: "اصلی",
    featured: true,
    // D5: an employee session is 403 at the API; never offer the entry point.
    role: ["user", "admin"],
  },
  {
    href: "/dashboard/reports",
    icon: <FileText />,
    label: "گزارش‌ها",
    description: "فروش، انبار، شیفت‌ها و امتیازها در یک نگاه",
    section: "اصلی",
    capability: "reports:read",
  },
  {
    href: "/dashboard/menus",
    icon: <MenuSquare />,
    label: "مدیریت منوها",
    description: "ساخت، ویرایش و سازماندهی منوها",
    section: "منو و سفارش",
    role: ["user", "admin"],
  },
  {
    href: "/dashboard/menu/create",
    icon: <PlusCircle />,
    label: "ساخت منو",
    description: "منوی دیجیتال جدید در چند قدم",
    section: "منو و سفارش",
    role: ["user", "admin"],
  },
  {
    href: "/dashboard/orders",
    icon: <ShoppingCart />,
    label: "سفارشات",
    description: "پیگیری سفارش‌های فعال",
    section: "منو و سفارش",
    capability: "orders:read",
  },
  {
    href: "/dashboard/kitchen",
    icon: <CookingPot />,
    label: "آشپزخانه",
    description: "صف سفارش‌ها روی صفحه آشپزخانه",
    section: "منو و سفارش",
    capability: "kitchen:read",
  },
  {
    href: "/dashboard/tables",
    icon: <Armchair />,
    label: "میزها و سالن",
    description: "نقشه میزها، بخش‌های سالن و وضعیت اشغال",
    section: "عملیات",
    capability: "tables:read",
  },
  {
    href: "/dashboard/reservations",
    icon: <CalendarDays />,
    label: "رزرو و لیست انتظار",
    description: "رزرو میز، تقویم رزروها و صف انتظار",
    section: "عملیات",
    capability: "tables:read",
  },
  {
    href: "/dashboard/complaints",
    icon: <MessageSquare />,
    label: "شکایت‌ها",
    description: "بررسی و پاسخ به شکایت مشتریان",
    section: "منو و سفارش",
    role: ["user", "admin"],
  },
  {
    href: "/dashboard/messages",
    icon: <Bell />,
    label: "پیام‌ها",
    description: "پیام‌های سیستم و اطلاع‌رسانی‌ها",
    section: "منو و سفارش",
  },
  {
    href: "/dashboard/ratings",
    icon: <Star />,
    label: "امتیازها",
    description: "نظرها و مدیریت نمایش",
    section: "منو و سفارش",
    role: ["user", "admin"],
  },
  {
    href: "/dashboard/stock-proposals",
    icon: <Package />,
    label: "پیشنهادهای انبار",
    description: "ثبت پیشنهاد و تأیید یا رد آن",
    section: "عملیات",
    capability: "inventory:read",
  },
  {
    href: "/dashboard/debts",
    icon: <CreditCard />,
    label: "بدهی مشتریان",
    description: "مانده بدهی و تسویه نسیه",
    section: "منو و سفارش",
    capability: "debts:read",
  },
  {
    href: "/dashboard/customers",
    icon: <Contact />,
    label: "مشتریان",
    description: "پروفایل، سفارش‌ها و بدهی هر مشتری",
    section: "منو و سفارش",
    capability: "customers:read",
  },
  {
    href: "/dashboard/inventory",
    icon: <Package />,
    label: "انبارداری",
    description: "موجودی اقلام و کنترل ورود و خروج",
    section: "عملیات",
    capability: "inventory:read",
  },
  {
    href: "/dashboard/suppliers",
    icon: <Building2 />,
    label: "تأمین‌کنندگان",
    description: "دفترچه تماس تأمین‌کنندگان",
    section: "عملیات",
    capability: "inventory:read",
  },
  {
    href: "/dashboard/purchases",
    icon: <ShoppingBag />,
    label: "سفارش‌های خرید",
    description: "خرید، تأیید و رسید کالا",
    section: "عملیات",
    capability: "inventory:read",
  },
  {
    href: "/dashboard/inventory/counts",
    icon: <ClipboardList />,
    label: "شمارش انبار",
    description: "شمارش فیزیکی و اصلاح اختلاف",
    section: "عملیات",
    capability: "inventory:read",
  },
  {
    href: "/dashboard/expenses",
    icon: <Receipt />,
    label: "هزینه‌ها",
    description: "ثبت و پیگیری هزینه‌های کسب‌وکار",
    section: "عملیات",
    capability: "expenses:read",
  },
  {
    href: "/dashboard/recipes",
    icon: <ChefHat />,
    label: "رسپی‌ها",
    description: "بهای تمام‌شده و تاریخچه مواد",
    section: "عملیات",
    role: ["user", "admin"],
  },
  {
    href: "/dashboard/media",
    icon: <ImagePlus />,
    label: "کتابخانه رسانه",
    description: "مشاهده و حذف فایل‌های بارگذاری‌شده",
    section: "عملیات",
    capability: "media:write",
  },
  {
    href: "/dashboard/settings",
    icon: <Settings />,
    label: "تنظیمات",
    description: "پروفایل، امنیت، ظاهر و صورت‌حساب",
    section: "مدیریت",
    role: ["admin"],
  },
  {
    href: "/dashboard/employees",
    icon: <Users />,
    label: "کارمندان",
    description: "مدیریت کارمندان و دسترسی‌ها",
    section: "مدیریت",
    role: ["user", "admin"],
  },
  {
    href: "/dashboard/cash-registers",
    icon: <Wallet />,
    label: "صندوق‌ها",
    description: "مدیریت صندوق‌های فروش",
    section: "مدیریت",
    role: ["user", "admin"],
  },
  {
    href: "/dashboard/shifts",
    icon: <Clock />,
    label: "شیفت‌ها",
    description: "شیفت‌ها و عملکرد کارمندان",
    section: "مدیریت",
    role: ["user", "admin"],
  },
  {
    href: "/dashboard/my-shift",
    icon: <Clock />,
    label: "شیفت من",
    description: "شروع و پایان شیفت",
    section: "عملیات",
    role: ["user", "admin", "employee"],
    capability: "shifts:read",
  },
  {
    href: "/dashboard/pos",
    icon: <ShoppingCart />,
    label: "ثبت سفارش",
    description: "فروش روی صندوق خودت",
    section: "عملیات",
    role: ["user", "admin", "employee"],
    capability: "orders:write",
  },
];

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <Auth>
      {/* h-dvh, not h-screen: on mobile the browser chrome makes 100vh taller
          than the visible area, which would park the bottom of `main` under the
          URL bar. */}
      <div className="relative flex h-dvh overflow-hidden bg-sand-50 dark:bg-night-900">
        {/* Desktop-only column: below `md` the phone navigates from the fixed
            bottom bar plus the «بیشتر» page, so this column is hidden there. */}
        <div className="hidden md:block shrink-0 h-dvh z-40">
          <Sidebar links={links} />
        </div>

        <div className="flex-1 min-w-0 flex flex-col h-dvh overflow-hidden">
          {/* Desktop-only bar: the phone gets its title from each page itself. */}
          <div className="hidden md:block shrink-0 z-20">
            <DashboardHeader links={links} />
          </div>

          {/* Gutters are spelled per side (`px`/`pt`), never with a `p-*`
              shorthand: a shorthand in a later breakpoint (e.g. `sm:p-4`)
              would override a `pb-*` reserve in stylesheet order. `main`
              carries no mobile bottom padding on purpose — the tab-bar
              reserve lives in `dashboard/template.tsx` (browsers drop a
              scroll container's `padding-bottom` from the scrollable
              overflow once content overflows). */}
          <main
            data-shell-main=""
            className="flex-1 min-h-0 overflow-y-auto px-3 pt-3 sm:px-4 sm:pt-4 md:px-6 md:pt-6 pb-0 md:pb-6"
          >
            <div className="relative z-10 max-w-7xl mx-auto w-full h-full">
              {children}
            </div>
          </main>
        </div>

        <MobileTabBar links={links} />
      </div>
    </Auth>
  );
}