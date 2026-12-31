"use client";

import { motion, useReducedMotion } from "framer-motion";
import { usePathname } from "next/navigation";
import { ReactNode, useEffect } from "react";
import {
  dashboardScrollKey,
  scrollerScrollKey,
  scrollTopForNavigation,
} from "@/features/dashboard/scroll-restoration";
import { shouldHideMobileTabBar } from "@/libs/shell";

/**
 * Bottom reserve for the fixed mobile tab bar (`min-h-14` + safe-area).
 * It must be in-flow *after* the page content (not a padding on the `main`
 * scroll container): browsers drop a scroll container's `padding-bottom`
 * from the scrollable overflow once content overflows, and a sibling placed
 * after the `h-full` wrapper lands above the overflow bottom — both leave
 * the last card/button under the bar. Hidden from `md` where the bar no
 * longer exists.
 */
const tabBarSpacer = (
  <div
    aria-hidden="true"
    className="h-[calc(5rem_+_env(safe-area-inset-bottom))] md:hidden"
  />
);

/**
 * Saved scroll offsets, keyed by page URL + scroller name. Module scope on
 * purpose: this template remounts on every navigation (that is what replays
 * the fade), so per-instance state would lose the offset exactly when Back
 * needs it.
 */
const savedScrollTops = new Map<string, number>();
let popNavigationPending = false;

/**
 * Wraps every dashboard page so a navigation feels like a page change instead of
 * a jump: the content fades and lifts a few pixels into place.
 *
 * `template.tsx` remounts on each navigation, which is what makes the animation
 * replay — a layout would keep the same instance and nothing would animate.
 * The offset is deliberately small and the duration short: this runs on every
 * route change, and motion that draws attention to itself gets tiring fast.
 * `useReducedMotion` removes it entirely for users who asked for less motion.
 *
 * `h-full` is load-bearing, not decoration. It sits between `main`'s
 * `h-full` wrapper and the nested-scroll layouts below it (`settings`, `admin`,
 * `assistant` — `h-full min-h-0 flex …` + a `overflow-auto` content column).
 * A percentage height against an auto-height parent resolves to `auto`, so
 * without this every one of those scrollers is inert and `main` scrolls the
 * whole page instead. The reduced-motion branch returns a bare fragment, whose
 * children already sit directly in the definite-height wrapper — both paths
 * therefore end up the same height.
 *
 * Scroll ownership also lives here, because the dashboard scroller is `main`
 * (and, on settings, its named content column) inside the persisted layout —
 * the window never scrolls, so the router's own restoration cannot see it.
 * Every forward navigation starts at the top, Back/Forward returns to the
 * offset saved when that page was left, and a hash target is never moved.
 * The decision itself is the pure `scrollTopForNavigation` helper.
 */
export default function DashboardTemplate({
  children,
}: {
  children: ReactNode;
}) {
  const reduceMotion = useReducedMotion();
  const pathname = usePathname();

  useEffect(() => {
    const pageKey = dashboardScrollKey(
      window.location.pathname,
      window.location.search
    );
    const isPopNavigation = popNavigationPending;
    popNavigationPending = false;
    const hasHash = window.location.hash.length > 0;

    const main = document.querySelector<HTMLElement>("[data-shell-main]");
    const scrollers: { name: string; element: HTMLElement }[] = [];
    if (main) scrollers.push({ name: "main", element: main });
    main
      ?.querySelectorAll<HTMLElement>("[data-shell-scroll]")
      .forEach((element) => {
        if (element.dataset.shellScroll) {
          scrollers.push({
            name: element.dataset.shellScroll,
            element,
          });
        }
      });

    const targets = scrollers
      .map((scroller) => ({
        ...scroller,
        key: scrollerScrollKey(pageKey, scroller.name),
        top: scrollTopForNavigation({
          isPopNavigation,
          savedTop: savedScrollTops.get(
            scrollerScrollKey(pageKey, scroller.name)
          ),
          hasHash,
        }),
      }))
      .filter(
        (target): target is typeof target & { top: number } =>
          target.top !== null
      );

    let userTookOver = false;
    const markUserTookOver = () => {
      userTookOver = true;
    };
    const applyTargets = () => {
      for (const target of targets) target.element.scrollTop = target.top;
    };
    // Apply after paint, twice: the entering page may not have its final
    // height on the first frame, and a restore clamped to a short page
    // would silently land at the wrong offset.
    let frame = requestAnimationFrame(() => {
      applyTargets();
      frame = requestAnimationFrame(applyTargets);
    });
    // Back/Forward to a page whose data arrives async: the saved offset only
    // becomes reachable once the list grew. One guarded retry, skipped the
    // moment the user scrolls themselves.
    let retry = 0;
    if (isPopNavigation) {
      retry = window.setTimeout(() => {
        if (!userTookOver) applyTargets();
      }, 350);
    }

    const saveTop = (name: string, element: HTMLElement) => {
      savedScrollTops.set(scrollerScrollKey(pageKey, name), element.scrollTop);
    };
    const scrollHandlers = scrollers.map((scroller) => {
      const handler = () => saveTop(scroller.name, scroller.element);
      scroller.element.addEventListener("scroll", handler, { passive: true });
      return { element: scroller.element, handler };
    });
    const onPopState = () => {
      popNavigationPending = true;
      for (const scroller of scrollers) {
        saveTop(scroller.name, scroller.element);
      }
    };
    window.addEventListener("popstate", onPopState);
    window.addEventListener("wheel", markUserTookOver, { passive: true });
    window.addEventListener("touchmove", markUserTookOver, { passive: true });
    window.addEventListener("pointerdown", markUserTookOver);

    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(retry);
      window.removeEventListener("popstate", onPopState);
      window.removeEventListener("wheel", markUserTookOver);
      window.removeEventListener("touchmove", markUserTookOver);
      window.removeEventListener("pointerdown", markUserTookOver);
      for (const { element, handler } of scrollHandlers) {
        element.removeEventListener("scroll", handler);
        const scroller = scrollers.find((item) => item.element === element);
        if (scroller) saveTop(scroller.name, element);
      }
    };
  }, [pathname]);

  // The focused assistant chat hides the mobile tab bar, so it also drops
  // the bar's in-flow reserve: the chat owns the full visible height.
  const spacer = shouldHideMobileTabBar(pathname ?? "") ? null : tabBarSpacer;

  if (reduceMotion) return <>{children}{spacer}</>;

  return (
    <motion.div
      className="h-full"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: "easeOut" }}
    >
      {children}
      {spacer}
    </motion.div>
  );
}
