import { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { LogOut, Menu } from "lucide-react";
import { Button } from "@/components/Button";
import ThemeToggle from "@/components/ThemeToggle";
import { MOBILE_MENU_TRIGGER_ID } from "@/libs/focus-trap";
import { resolveTitle } from "@/libs/shell";
import { useUiStore } from "@/stores/ui-store";
import { useAuthStore } from "@/stores/auth-store";
import type { AdminNavLink } from "@/libs/admin-nav";

/**
 * DS v3 shell header (admin): title resolves from the nav link matching the
 * pathname (exact match, else the longest parent); mobile hamburger opens the
 * sidebar drawer; theme toggle, profile chip, logout.
 */
export default function AdminHeader({ links }: { links: AdminNavLink[] }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [loggingOut, setLoggingOut] = useState(false);
  const toggleMobileSidebar = useUiStore((s) => s.toggleMobileSidebar);
  const isSidebarMobileOpen = useUiStore((s) => s.isSidebarMobileOpen);
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);

  const current = resolveTitle(links, pathname);

  const handleLogout = () => {
    if (loggingOut) return;
    setLoggingOut(true);
    // Cookies are cleared server-side; always leave the panel even if the
    // call fails.
    logout()
      .catch(() => undefined)
      .finally(() => {
        navigate("/login", { replace: true });
        setLoggingOut(false);
      });
  };

  // Title and actions stay stacked until lg: at md the content column is only
  // ~450px once the sidebar and the gutters are taken.
  return (
    <header className="mx-3 sm:mx-4 md:mx-6 lg:mx-8 mt-3 sm:mt-4">
      <div className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm px-3 sm:px-4 md:px-6 py-3 sm:py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 sm:gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            id={MOBILE_MENU_TRIGGER_ID}
            type="button"
            onClick={() => toggleMobileSidebar()}
            className="md:hidden w-9 h-9 grid place-items-center rounded-lg border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 shadow-sm cursor-pointer shrink-0"
            aria-label="باز کردن منو"
            aria-expanded={isSidebarMobileOpen}
            aria-haspopup="dialog"
          >
            <Menu className="w-5 h-5 text-stone-600 dark:text-stone-300" />
          </button>

          <div className="min-w-0">
            <h1 className="text-xl md:text-2xl lg:text-3xl font-bold text-stone-900 dark:text-white truncate">
              {current?.label || "پنل مدیریت"}
            </h1>
            <p className="text-sm text-stone-500 dark:text-stone-400 mt-1 line-clamp-2">
              {current?.description || "مدیریت آوید از یک نقطه."}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0">
          <ThemeToggle />

          <div className="hidden lg:flex items-center gap-2 px-3 py-1.5 rounded-full border border-stone-200 dark:border-white/10">
            <span className="w-7 h-7 rounded-full bg-ember-500 text-white grid place-items-center text-xs font-semibold shrink-0">
              {(user?.businessName || user?.name || "پ").slice(0, 1)}
            </span>
            <span className="text-sm text-stone-700 dark:text-stone-300 truncate max-w-40">
              {user?.businessName || user?.name || "پروفایل"}
            </span>
          </div>

          <Button
            variant="destructive"
            size="sm"
            onClick={handleLogout}
            disabled={loggingOut}
            aria-label="خروج از حساب"
            className="shrink-0"
          >
            <LogOut className="w-4 h-4 me-1" />
            <span className="hidden sm:inline">خروج</span>
          </Button>
        </div>
      </div>
    </header>
  );
}
