"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";
import clsx from "clsx";
import React, { JSX } from "react";
import { canSeeLink } from "@/libs/shell";
import { useAppSelector } from "@/store/hooks";

function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(href + "/");
}

interface SidebarProps {
  links: {
    href: string;
    icon: JSX.Element;
    label: string;
    description: string;
    role?: ("user" | "admin" | "employee")[];
  }[];
}

/**
 * Section navigation for a nested dashboard area (settings, admin).
 *
 * Below `lg` this is a single horizontally scrolling pill row. That is the whole
 * point: the old vertical menu kept its labels at `min-w-max` and ate a third of
 * a phone's width, which is what made these pages unusable at 300px — the page
 * had two sidebars competing for one column. A pill row scrolls sideways, costs
 * one row of height, and is the pattern users already know from tab bars.
 *
 * From `lg` it becomes the vertical rail again, inset by `px-4` so the pills
 * are not flush against the content column's edge. It is `sticky` while
 * scrolling so a long form never strands the navigation off-screen.
 */
const SettingMenu: React.FC<SidebarProps> = ({ links }) => {
  const pathname = usePathname();
  const reduceMotion = useReducedMotion();
  const user = useAppSelector((state) => state.user.user);
  const visibleLinks = links.filter((link) =>
    canSeeLink(link, user?.role, user?.permissions)
  );

  return (
    <nav
      aria-label="منوی بخش"
      className="lg:w-52 lg:shrink-0"
    >
      {/* Sticky backdrop: the bar borrows the page surface with translucency
          so content scrolling underneath stays legible.

          Below `lg` the bar is full-bleed, so `-mx-*`/`px-*` come in matched
          pairs: the pills stay on the content column's edge while the backdrop
          and the horizontal scroller reach the real gutter of `main`
          (`p-3 sm:p-4 md:p-8`). A single `-mx-3` covers only the first of the
          three, and a bar that stops short lets content scroll through the gap.

          From `lg` it is a static rail with nothing to bleed into, so the
          margins go and the column gets honest `px-4` — the small end of the
          documented page-gutter scale, and the most `lg:w-52` can take before it
          squeezes the longest label.

          `z-20`, not `z-10`: `MultiSelectInput`'s dropdown is `absolute z-10`
          and the content column comes later in DOM order, so at equal z-index
          an open dropdown painted over this bar. This sits with the header in
          the shell ladder (content `z-10`, header and this `z-20`),
          and stays below the modals at `z-50`. */}
      <div className="sticky top-0 z-20 -mx-3 px-3 py-2 sm:-mx-4 sm:px-4 md:-mx-6 md:px-6 bg-white/95 dark:bg-night-900/95 backdrop-blur lg:static lg:mx-0 lg:px-4 lg:py-0 lg:bg-transparent lg:dark:bg-transparent lg:backdrop-blur-none">
        <ul className="flex lg:flex-col gap-2 overflow-x-auto lg:overflow-visible snap-x lg:snap-none pb-1 lg:pb-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {visibleLinks.map((link) => {
            const active = isActive(pathname, link.href);

            return (
              <li
                key={link.href}
                className="shrink-0 snap-start lg:snap-align-none"
              >
                <Link
                  href={link.href}
                  aria-current={active ? "page" : undefined}
                  className={clsx(
                    "group/nav relative flex items-center gap-2 px-3 py-2 rounded-xl text-sm font-medium whitespace-nowrap transition-colors motion-reduce:transition-none",
                    active
                      ? "text-ember-700 dark:text-ember-100"
                      : "text-stone-600 hover:text-ember-700 hover:bg-stone-100 dark:text-stone-300 dark:hover:text-white dark:hover:bg-white/5"
                  )}
                >
                  {/* One shared pill that slides between items. */}
                  {active && (
                    <motion.span
                      layoutId="section-nav-active"
                      className="absolute inset-0 rounded-xl bg-ember-100 dark:bg-ember-500/15 border border-ember-500/20"
                      transition={
                        reduceMotion
                          ? { duration: 0 }
                          : { type: "spring", stiffness: 420, damping: 34 }
                      }
                    />
                  )}

                  <span
                    className={clsx(
                      "relative z-10 shrink-0 transition-transform duration-200 motion-reduce:transition-none",
                      !active &&
                        "group-hover/nav:scale-110 motion-reduce:group-hover/nav:scale-100"
                    )}
                  >
                    {link.icon}
                  </span>
                  <span className="relative z-10">{link.label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </nav>
  );
};
export default SettingMenu;