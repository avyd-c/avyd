"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Armchair,
  Bell,
  BookOpen,
  Building2,
  CalendarDays,
  ChefHat,
  ChevronLeft,
  ClipboardList,
  Clock,
  Contact,
  CookingPot,
  CreditCard,
  ImagePlus,
  LogOut,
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
} from "lucide-react";
import { JSX, useEffect, useState } from "react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { logoutAPI } from "@/store/auth/action";
import { getUnreadCount } from "@/store/messaging/action";
import { canSeeLink, countBadgeLabel, groupSections, isActiveLink } from "@/libs/shell";
import { visibleNavLinks } from "@/features/subscription/nav-gate";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import ThemeToggle from "@/components/ThemeToggle";
import { UserType } from "@/store/user/userSlice";
import type { EmployeeCapability } from "@/features/employee/capabilities";
import { isOwnerRole } from "@/features/employee/capabilities";

interface MoreLink {
  href: string;
  icon: JSX.Element;
  label: string;
  description: string;
  section: string;
  /** Same marker as the sidebar entry, so "special" reads the same here. */
  featured?: boolean;
  role?: UserType["role"][];
  capability?: EmployeeCapability;
}

/**
 * Everything the bottom tab bar does not own. The four primary destinations
 * (خانه/صندوق/منو/گزارش‌ها) stay in the tab bar; پیام‌ها gets the prominent
 * slot below with its unread bubble; the profile card, the theme row and the
 * logout below mirror what the old drawer footer held. Entries, sections and
 * role flags mirror the dashboard layout's nav, so a role sees the same pages
 * here as it did in the drawer.
 */
const MORE_LINKS: MoreLink[] = [
  {
    href: "/dashboard/assistant",
    icon: <Sparkles />,
    label: "دستیار هوشمند",
    description: "گزارش بگیر یا تغییرات را با یک تأیید انجام بده",
    section: "اصلی",
    featured: true,
    // D5: employee sessions get 403 from the API; keep the entry invisible.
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
    href: "/dashboard/complaints",
    icon: <MessageSquare />,
    label: "شکایت‌ها",
    description: "بررسی و پاسخ به شکایت مشتریان",
    section: "منو و سفارش",
    role: ["user", "admin"],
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
    href: "/dashboard/stock-proposals",
    icon: <Package />,
    label: "پیشنهادهای انبار",
    description: "ثبت پیشنهاد و تأیید یا رد آن",
    section: "عملیات",
    capability: "inventory:read",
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
    href: "/dashboard/my-shift",
    icon: <Clock />,
    label: "شیفت من",
    description: "شروع و پایان شیفت",
    section: "عملیات",
    role: ["user", "admin", "employee"],
    capability: "shifts:read",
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
];

/**
 * The «بیشتر» page: the phone's drawer, as a page. Profile card up top,
 * prominent messages entry with its unread bubble, then the role-filtered nav
 * grouped by section, the theme row, and a full-width destructive logout.
 * One column, everything truncates — it holds together at 300px.
 */
export default function MorePage() {
  const dispatch = useAppDispatch();
  const pathname = usePathname();
  const router = useRouter();
  const [loggingOut, setLoggingOut] = useState(false);
  const user = useAppSelector((state) => state.user.user);
  const userRole = user?.role;
  const userPermissions = user?.permissions;
  const isOwner = isOwnerRole(userRole);
  const planLimits = useAppSelector(
    (state) => state.subscription.current?.plan.limits
  );
  const unreadMessages = useAppSelector(
    (state) => state.messaging.unreadTotal
  );
  const unreadBadge = countBadgeLabel(unreadMessages);

  // The tab bar already loads this, but the page is deep-linkable — a refresh
  // straight here must still light the bubble. Silent: no bubble on failure.
  useEffect(() => {
    dispatch(getUnreadCount())
      .unwrap()
      .catch(() => undefined);
  }, [dispatch]);

  const visibleLinks = visibleNavLinks(
    MORE_LINKS.filter((link) =>
      canSeeLink(link, userRole, userPermissions)
    ),
    planLimits
  );

  // Sections keep the order they were declared in, so the nav reads top-down.
  const sections = groupSections(visibleLinks);

  const handleLogout = () => {
    if (loggingOut) return;
    setLoggingOut(true);
    // logoutAPI.fulfilled clears auth + user slices; cookies are cleared
    // server-side. Always leave the dashboard, even if the call fails.
    // Employees return to their own login, owners to the owner login.
    const lastRole =
      typeof window !== "undefined"
        ? window.localStorage.getItem("avid_last_role")
        : null;
    dispatch(logoutAPI())
      .unwrap()
      .catch(() => undefined)
      .finally(() => {
        if (typeof window !== "undefined")
          window.localStorage.removeItem("avid_last_role");
        router.replace(lastRole === "employee" ? "/employee/login" : "/login");
      });
  };

  const displayName = user?.businessName || user?.name || "پروفایل";
  const messagesActive = isActiveLink(pathname, "/dashboard/messages");

  return (
    <div className="mx-auto w-full max-w-2xl min-w-0 space-y-4">
      <div className="min-w-0 pt-1">
        <h1 className="text-lg font-bold text-stone-900 dark:text-white truncate">
          بیشتر
        </h1>
        <p className="text-sm text-stone-500 dark:text-stone-400 truncate">
          همه بخش‌های پنل و پیام‌ها
        </p>
      </div>

      {isOwner && (
        <Card padded={false}>
          <Link
            href="/dashboard/settings/profile"
            className="flex items-center gap-3 min-w-0 p-4 rounded-2xl transition-colors motion-reduce:transition-none hover:bg-stone-100 dark:hover:bg-white/5 active:scale-[0.99] motion-reduce:active:scale-100"
          >
            <span className="w-11 h-11 rounded-xl bg-ember-500 text-white grid place-items-center text-base font-bold shrink-0">
              {displayName.slice(0, 1)}
            </span>
            <span className="flex-1 min-w-0">
              <span className="block text-sm font-semibold text-stone-900 dark:text-white truncate">
                {displayName}
              </span>
              <span className="block text-xs text-stone-500 dark:text-stone-400 truncate">
                مشاهده پروفایل
              </span>
            </span>
            <ChevronLeft className="w-5 h-5 shrink-0 text-stone-400 dark:text-stone-500" />
          </Link>
        </Card>
      )}

      <Card padded={false}>
        <Link
          href="/dashboard/messages"
          aria-current={messagesActive ? "page" : undefined}
          className="flex items-center gap-3 min-w-0 p-4 rounded-2xl transition-colors motion-reduce:transition-none hover:bg-stone-100 dark:hover:bg-white/5 active:scale-[0.99] motion-reduce:active:scale-100"
        >
          <span className="relative w-11 h-11 rounded-xl bg-ember-100 dark:bg-ember-500/15 text-ember-700 dark:text-ember-100 grid place-items-center shrink-0">
            <Bell className="w-5 h-5" />
            {unreadBadge && (
              <span className="absolute -top-1.5 -end-1.5 min-w-5 h-5 px-1 grid place-items-center rounded-full bg-red-600 text-white text-xs font-semibold">
                {unreadBadge}
              </span>
            )}
          </span>
          <span className="flex-1 min-w-0">
            <span className="block text-sm font-semibold text-stone-900 dark:text-white truncate">
              پیام‌ها
            </span>
            <span className="block text-xs text-stone-500 dark:text-stone-400 truncate">
              پیام‌های سیستم و اطلاع‌رسانی‌ها
            </span>
          </span>
          <ChevronLeft className="w-5 h-5 shrink-0 text-stone-400 dark:text-stone-500" />
        </Link>
      </Card>

      <Card padded={false}>
        <Link
          href="/help"
          target="_blank"
          rel="noreferrer"
          className="flex items-center gap-3 min-w-0 p-4 rounded-2xl transition-colors motion-reduce:transition-none hover:bg-stone-100 dark:hover:bg-white/5 active:scale-[0.99] motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500"
        >
          <span className="w-11 h-11 rounded-xl bg-ember-100 dark:bg-ember-500/15 text-ember-700 dark:text-ember-100 grid place-items-center shrink-0">
            <BookOpen className="w-5 h-5" />
          </span>
          <span className="flex-1 min-w-0">
            <span className="block text-sm font-semibold text-stone-900 dark:text-white truncate">
              راهنما
            </span>
            <span className="block text-xs text-stone-500 dark:text-stone-400 truncate">
              راهنمای استفاده از آوید؛ بدون ورود هم باز می‌شود
            </span>
          </span>
          <ChevronLeft className="w-5 h-5 shrink-0 text-stone-400 dark:text-stone-500" />
        </Link>
      </Card>

      {sections.map((section) => (
        <section key={section} aria-label={section} className="min-w-0">
          <h2 className="px-1 mb-2 text-xs font-medium text-stone-500 dark:text-stone-400 truncate">
            {section}
          </h2>
          <Card padded={false}>
            <ul className="divide-y divide-stone-100 dark:divide-white/5">
              {visibleLinks
                .filter((link) => link.section === section)
                .map((link) => {
                  const active = isActiveLink(pathname, link.href);

                  return (
                    <li key={link.href} className="min-w-0">
                      <Link
                        href={link.href}
                        aria-current={active ? "page" : undefined}
                        className="flex items-center gap-3 min-w-0 px-4 py-3 transition-colors motion-reduce:transition-none hover:bg-stone-100 dark:hover:bg-white/5 active:scale-[0.99] motion-reduce:active:scale-100 first:rounded-t-2xl last:rounded-b-2xl"
                      >
                        <span className="w-9 h-9 rounded-xl bg-stone-100 dark:bg-white/5 text-stone-600 dark:text-stone-300 grid place-items-center shrink-0 [&>svg]:w-5 [&>svg]:h-5">
                          {link.icon}
                        </span>
                        <span className="flex-1 min-w-0">
                          <span
                            className={
                              active
                                ? "block text-sm font-semibold text-ember-700 dark:text-ember-100 truncate"
                                : "block text-sm font-medium text-stone-800 dark:text-stone-100 truncate"
                            }
                          >
                            {link.label}
                          </span>
                          <span className="block text-xs text-stone-500 dark:text-stone-400 truncate">
                            {link.description}
                          </span>
                        </span>
                        {link.featured && (
                          <Sparkles className="w-4 h-4 shrink-0 text-caramel-500 dark:text-caramel-300" />
                        )}
                        <ChevronLeft className="w-5 h-5 shrink-0 text-stone-400 dark:text-stone-500" />
                      </Link>
                    </li>
                  );
                })}
            </ul>
          </Card>
        </section>
      ))}

      <Card padded={false}>
        <div className="flex items-center justify-between gap-2 min-w-0 p-4">
          <span className="text-sm font-medium text-stone-800 dark:text-stone-100 truncate">
            حالت نمایش
          </span>
          <ThemeToggle />
        </div>
      </Card>

      <Button
        variant="destructive"
        onClick={handleLogout}
        disabled={loggingOut}
        className="w-full min-h-11"
      >
        <LogOut className="w-4 h-4 me-1" />
        {loggingOut ? "لطفا صبر کنید..." : "خروج از حساب"}
      </Button>
    </div>
  );
}
