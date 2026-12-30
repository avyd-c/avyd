"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { FileText, Home, Menu, MenuSquare, ShoppingCart } from "lucide-react";
import { JSX, useEffect } from "react";
import { cn } from "@/libs/utils";
import {
  canSeeLink,
  countBadgeLabel,
  mobileTabActive,
  moreTabActive,
} from "@/libs/shell";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { getUnreadCount } from "@/store/messaging/action";
import { UserType } from "@/store/user/userSlice";
import { visibleNavLinks } from "@/features/subscription/nav-gate";
import type { EmployeeCapability } from "@/features/employee/capabilities";

interface MobileTabLink {
  href: string;
  icon: JSX.Element;
  label: string;
  description: string;
  section: string;
  /** Same flags as the sidebar entry the tab points at. */
  featured?: boolean;
  role?: UserType["role"][];
  capability?: EmployeeCapability;
}

interface MobileTabBarProps {
  links: MobileTabLink[];
}

/**
 * The four primary destinations are fixed on purpose: a bar that reshuffles
 * per role moves the same button under the owner's thumb. `links` is read for
 * the sidebar's role filter only, so a tab whose nav entry the role cannot see
 * is not rendered (the «بیشتر» page still lists everything else).
 */
const PRIMARY_TABS = [
  { href: "/dashboard", label: "خانه", icon: Home },
  { href: "/dashboard/orders", label: "سفارش‌ها", icon: ShoppingCart },
  { href: "/dashboard/menus", label: "منو", icon: MenuSquare },
  { href: "/dashboard/reports", label: "گزارش‌ها", icon: FileText },
] as const;

const ITEM_CLASSES =
  "relative flex-1 min-w-0 flex flex-col items-center justify-center gap-0.5 min-h-14 py-2 text-[10px] font-medium transition-colors motion-reduce:transition-none";
const ACTIVE_CLASSES = "text-ember-700 dark:text-caramel-300";
const IDLE_CLASSES =
  "text-stone-500 dark:text-stone-400 hover:text-ember-700 dark:hover:text-caramel-300";

/**
 * The phone's primary navigation: a fixed bar below `md`, above the safe area.
 * «بیشتر» is a link to the `/dashboard/more` page, and it is the one tab that
 * stays lit whenever the current route is not one of the four primary
 * destinations — so the bar always shows where you are. It carries the unread
 * messages bubble, so notifications stay one tap away without the header bell.
 */
export default function MobileTabBar({ links }: MobileTabBarProps) {
  const dispatch = useAppDispatch();
  const pathname = usePathname();
  const userRole = useAppSelector((state) => state.user.user?.role);
  const userPermissions = useAppSelector((state) => state.user.user?.permissions);
  const planLimits = useAppSelector(
    (state) => state.subscription.current?.plan.limits
  );
  // The header bell owns this fetch on desktop, but the header is hidden on
  // the phone — so the tab bar loads the count itself. A failure is silent:
  // the bubble simply does not show.
  useEffect(() => {
    dispatch(getUnreadCount())
      .unwrap()
      .catch(() => undefined);
  }, [dispatch]);
  // The summary is null until the first board/summary request answers; the
  // dashboard home now carries the same figure in the reports overview, so the
  // badge works before the owner ever opens the orders board.
  const boardActive = useAppSelector((state) => state.order.summary?.active);
  const overviewActive = useAppSelector(
    (state) => state.reports.overview?.sales?.summary.active
  );
  const ordersBadge = countBadgeLabel(boardActive ?? overviewActive);
  const unreadMessages = useAppSelector(
    (state) => state.messaging.unreadTotal
  );
  const unreadBadge = countBadgeLabel(unreadMessages);

  const visibleHrefs = new Set(
    visibleNavLinks(
      links.filter((link) =>
        canSeeLink(link, userRole, userPermissions)
      ),
      planLimits
    ).map((link) => link.href)
  );
  const tabs = PRIMARY_TABS.filter((tab) => visibleHrefs.has(tab.href));

  // Only the tabs actually rendered own "primary": on a plan-filtered bar a
  // hidden destination must fall through to «بیشتر», not leave every tab dim.
  const moreActive = moreTabActive(
    pathname,
    tabs.map((tab) => tab.href)
  );

  return (
    <nav
      aria-label="ناوبری موبایل"
      className="md:hidden fixed inset-x-0 bottom-0 z-30 bg-cream-50 dark:bg-night-800 border-t border-stone-200 dark:border-white/10 pb-[env(safe-area-inset-bottom)]"
    >
      <div className="flex items-stretch">
        {tabs.map((tab) => {
          const active = mobileTabActive(pathname, tab.href);
          const Icon = tab.icon;

          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                ITEM_CLASSES,
                active ? ACTIVE_CLASSES : IDLE_CLASSES
              )}
            >
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 inset-x-0 h-1 bg-ember-500 dark:bg-caramel-400"
                />
              )}

              <span className="relative">
                <Icon className="w-5 h-5" />
                {tab.href === "/dashboard/orders" && ordersBadge && (
                  <span
                    aria-hidden="true"
                    className="absolute -top-1.5 -end-2 min-w-4 h-4 px-1 grid place-items-center rounded-full bg-red-600 text-white text-[9px] font-semibold leading-none"
                  >
                    {ordersBadge}
                  </span>
                )}
              </span>

              <span className="max-w-full truncate">{tab.label}</span>
            </Link>
          );
        })}

        <Link
          href="/dashboard/more"
          aria-current={moreActive ? "page" : undefined}
          aria-label="بیشتر"
          className={cn(
            ITEM_CLASSES,
            moreActive ? ACTIVE_CLASSES : IDLE_CLASSES
          )}
        >
          {moreActive && (
            <span
              aria-hidden="true"
              className="absolute top-0 inset-x-0 h-1 bg-ember-500 dark:bg-caramel-400"
            />
          )}
          <span className="relative">
            <Menu className="w-5 h-5" />
            {unreadBadge && (
              <span
                aria-hidden="true"
                className="absolute -top-1.5 -end-2 min-w-4 h-4 px-1 grid place-items-center rounded-full bg-red-600 text-white text-[9px] font-semibold leading-none"
              >
                {unreadBadge}
              </span>
            )}
          </span>
          <span className="max-w-full truncate">بیشتر</span>
        </Link>
      </div>
    </nav>
  );
}
