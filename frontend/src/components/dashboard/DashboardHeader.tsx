"use client";
import React, { JSX, useEffect, useState } from "react";
import Link from "next/link";
import ThemeToggle from "@/components/ThemeToggle";
import { Button } from "@/components/Button";
import { Bell, BookOpen, LogOut, Sparkles } from "lucide-react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { usePathname, useRouter } from "next/navigation";
import { logoutAPI } from "@/store/auth/action";
import { getUnreadCount } from "@/store/messaging/action";
import { canSeeLink, countBadgeLabel, resolveTitle } from "@/libs/shell";
import { navEntryVisible } from "@/features/subscription/nav-gate";
import {
  helpArticleForDashboardPath,
  helpHref,
} from "@/features/help/registry";
import {
  isOwnerRole,
  type EmployeeCapability,
} from "@/features/employee/capabilities";

interface HeaderLink {
  href: string;
  icon: JSX.Element;
  label: string;
  description: string;
  capability?: EmployeeCapability;
}

interface HeaderProps {
  links: HeaderLink[];
}

/**
 * The dashboard's desktop-only bar (`hidden md:block`). One row: brand + title
 * on the start side, then the controls that fit (bell, theme from `sm`, logout
 * from `md`, profile and assistant from `lg`). The phone gets its navigation
 * from the fixed bottom bar and its profile/theme/logout from the «بیشتر»
 * page, so there is no hamburger here at all.
 */
const DashboardHeader: React.FC<HeaderProps> = ({ links }) => {
  const dispatch = useAppDispatch();
  const pathname = usePathname();
  const router = useRouter();
  const [loggingOut, setLoggingOut] = useState(false);
  const user = useAppSelector((state) => state.user.user);
  const isOwner = isOwnerRole(user?.role);
  const planLimits = useAppSelector(
    (state) => state.subscription.current?.plan.limits
  );
  const unreadMessages = useAppSelector(
    (state) => state.messaging.unreadTotal
  );
  const unreadBadge = countBadgeLabel(unreadMessages);

  // The header lives in the layout, so this runs once per dashboard mount, not
  // once per page. A failure is silent: the bell simply shows no bubble.
  useEffect(() => {
    dispatch(getUnreadCount())
      .unwrap()
      .catch(() => undefined);
  }, [dispatch]);

  // A parent route (/dashboard/menus/123) has to resolve to its section entry,
  // otherwise every detail page falls back to the generic title.
  const current = resolveTitle(links, pathname);

  // Contextual help: the article for this route is offered only when the
  // route's nav entry is actually visible to this session (role/capability
  // and plan gate) — a section the user cannot open must not be taught as if
  // it were theirs. Otherwise (or where no article exists yet) the button
  // falls back to the public help home, which needs no session at all.
  const contextualArticle = helpArticleForDashboardPath(pathname);
  const visibleArticle =
    contextualArticle &&
    current &&
    canSeeLink(current, user?.role, user?.permissions) &&
    navEntryVisible(planLimits, current.href)
      ? contextualArticle
      : null;
  const helpLinkHref = visibleArticle ? helpHref(visibleArticle) : "/help";
  const helpLinkLabel = visibleArticle
    ? `راهنما: ${visibleArticle.title}`
    : "راهنمای آوید";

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

  return (
    <header className="mx-3 mt-3 hidden md:block">
      <div className="rounded-2xl bg-cream-50 dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm px-3 py-2.5 min-h-14 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-9 h-9 rounded-xl bg-ember-500 text-cream-50 grid place-items-center font-extrabold text-base shrink-0">
            آ
          </span>

          <div className="min-w-0">
            {/* The page owns the route's single H1; this bar is desktop-only
                chrome, so a heading here would double the page title at md+
                and vanish below it. Same visual style, no heading semantics. */}
            <p className="text-base sm:text-lg md:text-2xl lg:text-3xl font-bold text-stone-900 dark:text-white truncate">
              {current?.label || "داشبورد من"}
            </p>
            <p className="hidden md:block text-sm text-stone-500 dark:text-stone-400 line-clamp-2">
              {current?.description || "خوش اومدی! همه چیز اینجاست."}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <Link
            href={helpLinkHref}
            target="_blank"
            rel="noreferrer"
            aria-label={helpLinkLabel}
            title={helpLinkLabel}
            className="w-11 h-11 grid place-items-center rounded-xl text-stone-600 dark:text-stone-300 hover:text-ember-700 dark:hover:text-caramel-300 hover:bg-stone-100 dark:hover:bg-white/5 transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500 shrink-0"
          >
            <BookOpen className="w-5 h-5" />
          </Link>
          <Link
            href="/dashboard/messages"
            aria-label="پیام‌ها"
            title="پیام‌ها"
            className="relative w-11 h-11 grid place-items-center rounded-xl text-stone-600 dark:text-stone-300 hover:text-ember-700 dark:hover:text-caramel-300 hover:bg-stone-100 dark:hover:bg-white/5 transition-colors motion-reduce:transition-none shrink-0"
          >
            <Bell className="w-5 h-5" />
            {unreadBadge && (
              <span className="absolute top-1 end-1 min-w-4 h-4 px-1 grid place-items-center rounded-full bg-red-600 text-white text-[9px] font-semibold leading-none">
                {unreadBadge}
              </span>
            )}
          </Link>

          {canSeeLink(
            { role: ["user", "admin"] },
            user?.role,
            user?.permissions
          ) &&
            navEntryVisible(planLimits, "/dashboard/assistant") && (
            <Link
              href="/dashboard/assistant"
              className="hidden lg:flex shrink-0 items-center justify-center rounded-xl font-medium transition-all active:scale-[0.97] motion-reduce:active:scale-100 focus:outline-none focus:ring-2 focus:ring-ember-500/50 cursor-pointer border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-stone-800 dark:text-stone-100 hover:border-ember-500 px-4 py-1.5 text-sm"
            >
              <Sparkles className="w-4 h-4 me-1 text-ember-500" />
              <span className="hidden xl:inline">دستیار هوشمند</span>
            </Link>
          )}

          <div className="hidden sm:block shrink-0">
            <ThemeToggle />
          </div>

          {isOwner && (
            <Link
              href="/dashboard/settings/profile"
              className="hidden lg:flex items-center gap-2 px-3 py-1.5 rounded-full border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 hover:border-ember-500 transition-colors motion-reduce:transition-none"
            >
              <span className="w-7 h-7 rounded-full bg-ember-500 text-white grid place-items-center text-xs font-semibold shrink-0">
                {(user?.businessName || user?.name || "آ").slice(0, 1)}
              </span>
              <span className="text-sm text-stone-700 dark:text-stone-200 truncate max-w-40">
                {user?.businessName || user?.name || "پروفایل"}
              </span>
            </Link>
          )}

          {/* Below md this bar is hidden and the «بیشتر» page owns logout;
              the label drops to icon-only from md so the row still fits
              at 768px. */}
          <Button
            variant="destructive"
            size="sm"
            onClick={handleLogout}
            disabled={loggingOut}
            aria-label="خروج از حساب"
            className="hidden md:inline-flex shrink-0"
          >
            <LogOut className="w-4 h-4 me-1" />
            <span className="hidden sm:inline">خروج</span>
          </Button>
        </div>
      </div>
    </header>
  );
};

export default DashboardHeader;
