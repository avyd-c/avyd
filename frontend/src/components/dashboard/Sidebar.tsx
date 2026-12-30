"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import Image from "next/image";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowRightFromLine, Sparkles } from "lucide-react";
import clsx from "clsx";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { toggleSidebarSmall } from "@/store/ui/uiSlice";
import React, { JSX } from "react";
import { UserType } from "@/store/user/userSlice";
import {
  canSeeLink,
  countBadgeLabel,
  groupSections,
  isActiveLink,
  sidebarToggleLabel,
} from "@/libs/shell";
import { visibleNavLinks } from "@/features/subscription/nav-gate";
import type { EmployeeCapability } from "@/features/employee/capabilities";

interface SidebarLink {
  href: string;
  icon: JSX.Element;
  label: string;
  description: string;
  section: string;
  /** Painted like any other entry plus a Sparkles marker, so it reads as "special". */
  featured?: boolean;
  role?: UserType["role"][];
  capability?: EmployeeCapability;
}

interface SidebarProps {
  links: SidebarLink[];
}

const Sidebar: React.FC<SidebarProps> = ({ links }) => {
  const dispatch = useAppDispatch();
  const isSidebarFull = useAppSelector((state) => state.ui.isSidebarFull);
  const userRole = useAppSelector((state) => state.user.user?.role);
  const userPermissions = useAppSelector((state) => state.user.user?.permissions);
  const unreadMessages = useAppSelector(
    (state) => state.messaging?.unreadTotal ?? 0
  );
  const unreadBadge = countBadgeLabel(unreadMessages);
  const businessName = useAppSelector(
    (state) => state.user.user?.businessName
  );
  const planLimits = useAppSelector(
    (state) => state.subscription.current?.plan.limits
  );

  const pathname = usePathname();
  const reduceMotion = useReducedMotion();

  const visibleLinks = visibleNavLinks(
    links.filter((link) =>
      canSeeLink(link, userRole, userPermissions)
    ),
    planLimits
  );

  // Sections keep the order they were declared in, so the nav reads top-down.
  const sections = groupSections(visibleLinks);

  return (
    <aside
      className={clsx(
        // Desktop-only: below `md` the layout hides this column entirely and
        // the phone navigates from the fixed bottom bar plus the «بیشتر»
        // page. Only one width may be emitted — `clsx` is a plain join, so
        // two would be resolved by stylesheet order, not by intent.
        "relative h-full border-l border-stone-200 dark:border-white/10 transition-all duration-200 motion-reduce:transition-none",
        isSidebarFull ? "w-64 lg:w-72" : "w-20"
      )}
    >

        <button
          onClick={() => dispatch(toggleSidebarSmall())}
          aria-label={sidebarToggleLabel(isSidebarFull)}
          className="hidden md:flex absolute -left-4 top-16 z-50 min-w-9 h-9 justify-center items-center rounded-full border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 shadow-sm hover:border-ember-500 transition-colors motion-reduce:transition-none cursor-pointer"
        >
          <ArrowRightFromLine
            className={clsx(
              "text-ink-500 dark:text-ember-100 transition-transform duration-200 motion-reduce:transition-none",
              {
                "rotate-180": !isSidebarFull,
              }
            )}
          />
        </button>

        {/* Budget for the collapsed rail: the column is 80px, so the card keeps
            `md:p-1.5` and every level inside it steps down with it —
            80 − 12 (card) − 12 (nav) − 12 (link) = 44px for a 36px icon
            tile. */}
        <div
          className={clsx(
            "h-full p-3 md:p-4",
            !isSidebarFull && "md:p-1.5"
          )}
        >
          <div className="h-full flex flex-col rounded-2xl bg-espresso-800 dark:bg-espresso-900 border border-espresso-700/60 dark:border-white/10 shadow-sm overflow-hidden">
            <div
              className={clsx(
                "flex items-center gap-3 shrink-0",
                isSidebarFull ? "p-4" : "p-3 md:p-1.5 md:justify-center"
              )}
            >
              <span className="h-10 w-[60px] grid place-items-center shrink-0">
                <Image
                  src="/logo-128.png"
                  alt="آوید"
                  width={60}
                  height={40}
                />
              </span>
              <div
                className={clsx(
                  "min-w-0 transition-opacity duration-200 motion-reduce:transition-none",
                  !isSidebarFull && "md:hidden"
                )}
              >
                <p className="font-extrabold text-cream-50 truncate">
                  آوید
                </p>
                <p className="text-xs text-espresso-200 truncate">
                  {businessName || "پنل مدیریت"}
                </p>
              </div>
            </div>

            <nav
              className={clsx(
                "flex-1 min-h-0 overflow-y-auto overflow-x-hidden pb-3",
                isSidebarFull ? "px-3" : "px-3 md:px-1.5"
              )}
            >
              {sections.map((section) => (
                <div key={section} className="mb-4 last:mb-0">
                  <p
                    className={clsx(
                      "px-3 mb-2 text-xs text-espresso-300 whitespace-nowrap",
                      !isSidebarFull && "md:hidden"
                    )}
                  >
                    {section}
                  </p>

                  <ul className="space-y-1">
                    {visibleLinks
                      .filter((link) => link.section === section)
                      .map((link) => {
                        const active = isActiveLink(pathname, link.href);

                        return (
                          <li key={link.href}>
                            <Link
                              href={link.href}
                              title={isSidebarFull ? undefined : link.label}
                              aria-current={active ? "page" : undefined}
                              className={clsx(
                                "group/nav relative flex items-center gap-3 p-2 rounded-xl transition-colors motion-reduce:transition-none active:scale-[0.98] motion-reduce:active:scale-100",
                                !isSidebarFull && "md:gap-0 md:justify-center md:p-1.5",
                                active
                                  ? "text-cream-50"
                                  : "text-espresso-100/80 hover:text-cream-50 hover:bg-white/5"
                              )}
                            >
                              {/* One pill, shared by every entry, so the
                                  highlight slides instead of blinking. */}
                              {active && (
                                <motion.span
                                  layoutId="sidebar-nav-active"
                                  className="absolute inset-0 rounded-xl bg-caramel-500/20 border border-caramel-400/30"
                                  transition={
                                    reduceMotion
                                      ? { duration: 0 }
                                      : { type: "spring", stiffness: 420, damping: 34 }
                                  }
                                />
                              )}

                              <span
                                className={clsx(
                                  "relative z-10 shrink-0 w-9 h-9 rounded-xl grid place-items-center transition-transform duration-200 motion-reduce:transition-none",
                                  active && "text-caramel-300",
                                  !active &&
                                    "group-hover/nav:scale-110 motion-reduce:group-hover/nav:scale-100"
                                )}
                              >
                                {link.icon}
                              </span>

                              <span
                                className={clsx(
                                  "relative z-10 text-sm font-medium truncate transition-opacity duration-200 motion-reduce:transition-none",
                                  !isSidebarFull && "md:hidden"
                                )}
                              >
                                {link.label}
                              </span>

                              {link.href === "/dashboard/messages" &&
                                unreadBadge && (
                                  <span className="relative z-10 shrink-0 min-w-5 h-5 px-1 grid place-items-center rounded-full bg-red-600 text-white text-xs font-semibold">
                                    {unreadBadge}
                                  </span>
                                )}

                              {link.featured && isSidebarFull && (
                                <Sparkles className="relative z-10 w-4 h-4 shrink-0 text-caramel-300" />
                              )}
                            </Link>
                          </li>
                        );
                      })}
                  </ul>
                </div>
              ))}
            </nav>
          </div>
        </div>
      </aside>
  );
};
export default Sidebar;
