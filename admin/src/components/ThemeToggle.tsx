import { useEffect, useState } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { resolveDark, useUiStore, type ThemeMode } from "@/stores/ui-store";

const MODE_ICON: Record<ThemeMode, typeof Monitor> = {
  system: Monitor,
  light: Sun,
  dark: Moon,
};

const MODE_LABEL: Record<ThemeMode, string> = {
  system: "سیستم",
  light: "روشن",
  dark: "تیره",
};

/**
 * Class-based dark mode (Tailwind v4 `@custom-variant dark` in index.css):
 * tri-state system → light → dark, persisted in ui-store. While the mode is
 * `system`, the `<html>.dark` class follows the OS preference live;
 * an explicit choice wins until the user cycles back to system.
 */
export default function ThemeToggle() {
  const mode = useUiStore((s) => s.mode);
  const cycleMode = useUiStore((s) => s.cycleMode);
  const [systemDark, setSystemDark] = useState(
    () => window.matchMedia?.("(prefers-color-scheme: dark)")?.matches ?? false,
  );

  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (!mq) return;
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const dark = resolveDark(mode, systemDark);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);

  const Icon = MODE_ICON[mode];

  return (
    <button
      onClick={cycleMode}
      className="w-11 h-11 rounded-full flex items-center justify-center transition-all duration-200 motion-reduce:transition-none shadow-md bg-white/20 dark:bg-white/10 backdrop-blur-md border border-white/30 hover:ring-1 hover:ring-ember-500 hover:scale-105 motion-reduce:hover:scale-100 active:scale-95 motion-reduce:active:scale-100 motion-reduce:transform-none cursor-pointer"
      aria-label={`تغییر تم — حالت فعلی: ${MODE_LABEL[mode]}`}
      title={`تم: ${MODE_LABEL[mode]}`}
    >
      {mode === "system" ? (
        <Monitor className="w-5 h-5 text-stone-500 dark:text-stone-300 drop-shadow" />
      ) : dark ? (
        <Icon className="w-5 h-5 text-yellow-300 drop-shadow" />
      ) : (
        <Icon className="w-5 h-5 text-yellow-500 drop-shadow" />
      )}
    </button>
  );
}
