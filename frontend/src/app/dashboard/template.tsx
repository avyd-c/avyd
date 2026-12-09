"use client";

import { motion, useReducedMotion } from "framer-motion";
import { ReactNode } from "react";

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
 */
export default function DashboardTemplate({
  children,
}: {
  children: ReactNode;
}) {
  const reduceMotion = useReducedMotion();

  if (reduceMotion) return <>{children}{tabBarSpacer}</>;

  return (
    <motion.div
      className="h-full"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: "easeOut" }}
    >
      {children}
      {tabBarSpacer}
    </motion.div>
  );
}