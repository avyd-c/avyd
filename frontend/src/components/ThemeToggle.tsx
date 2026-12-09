"use client";
import { useTheme } from "next-themes";
import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Moon, Sun } from "lucide-react";
import { nextThemeMode, parseThemeMode, themeModeLabel } from "@/libs/theme-mode";

export default function ThemeToggle() {
  const { theme, resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  const reduceMotion = useReducedMotion();

  useEffect(() => setMounted(true), []);
  if (!mounted) return null;

  // The *effective* theme: `resolvedTheme` is the OS result while the stored
  // choice is still `system` (the provider's `defaultTheme`), and equals the
  // explicit choice afterwards — so the button only ever shows Sun/Moon and
  // one tap pins the opposite explicit mode.
  const current = parseThemeMode(resolvedTheme ?? theme);
  const next = nextThemeMode(current);
  const label = themeModeLabel(current);
  const nextLabel = themeModeLabel(next);

  return (
    <button
      onClick={() => setTheme(next)}
      className="w-11 h-11 rounded-full flex items-center justify-center transition-all duration-200 motion-reduce:transition-none shadow-md bg-white/20 dark:bg-white/10 backdrop-blur-md border border-latte-300/70 dark:border-white/20 hover:ring-1 hover:ring-caramel-500 hover:scale-105 motion-reduce:hover:scale-100 active:scale-95 motion-reduce:active:scale-100"
      aria-label={`حالت نمایش: ${label} — تغییر به ${nextLabel}`}
      title={`حالت نمایش: ${label}`}
    >
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={current}
          initial={reduceMotion ? false : { rotate: -90, opacity: 0 }}
          animate={{ rotate: 0, opacity: 1 }}
          exit={reduceMotion ? { opacity: 0 } : { rotate: 90, opacity: 0 }}
          transition={{ duration: reduceMotion ? 0 : 0.2 }}
        >
          {current === "dark" ? (
            <Moon className="w-5 h-5 text-yellow-500 drop-shadow" />
          ) : (
            <Sun className="w-5 h-5 text-yellow-300 drop-shadow" />
          )}
        </motion.div>
      </AnimatePresence>
    </button>
  );
}
