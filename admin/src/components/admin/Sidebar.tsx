import { useEffect, useRef } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { ArrowRightFromLine, X } from "lucide-react";
import { cn } from "@/libs/utils";
import {
  FOCUSABLE_SELECTOR,
  MOBILE_MENU_TRIGGER_ID,
  trapTabIndex,
} from "@/libs/focus-trap";
import { groupSections, isActiveLink } from "@/libs/shell";
import { useUiStore } from "@/stores/ui-store";
import type { AdminNavLink } from "@/libs/admin-nav";

/**
 * DS v3 shell sidebar (admin): right-side rail, mobile overlay drawer that
 * closes on route change, collapse toggle persisted in ui-store. The active
 * link uses a static ember pill — no animation library in admin.
 */
export default function Sidebar({ links }: { links: AdminNavLink[] }) {
  const { pathname } = useLocation();
  const isSidebarFull = useUiStore((s) => s.isSidebarFull);
  const isSidebarMobileOpen = useUiStore((s) => s.isSidebarMobileOpen);
  const toggleMobileSidebar = useUiStore((s) => s.toggleMobileSidebar);
  const setMobileSidebar = useUiStore((s) => s.setMobileSidebar);
  const toggleSidebar = useUiStore((s) => s.toggleSidebar);
  const asideRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setMobileSidebar(false);
  }, [pathname, setMobileSidebar]);

  // The drawer is a modal surface below md: Escape closes it, Tab stays
  // inside, and focus returns to the hamburger that opened it. From md the
  // same aside is the permanent column, so a resize closes the drawer instead
  // of trapping Tab in a sidebar that is no longer modal.
  useEffect(() => {
    if (!isSidebarMobileOpen) return;
    const desktop = window.matchMedia("(min-width: 768px)");
    if (desktop.matches) {
      setMobileSidebar(false);
      return;
    }

    closeRef.current?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMobileSidebar(false);
        return;
      }
      if (e.key !== "Tab") return;
      const container = asideRef.current;
      if (!container) return;
      const focusable = Array.from(
        container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      ).filter((el) => el.getClientRects().length > 0);
      const next = trapTabIndex({
        count: focusable.length,
        activeIndex: focusable.indexOf(document.activeElement as HTMLElement),
        shiftKey: e.shiftKey,
      });
      if (next === null) return;
      e.preventDefault();
      focusable[next]?.focus();
    };

    const onViewportChange = () => {
      if (desktop.matches) setMobileSidebar(false);
    };

    document.addEventListener("keydown", onKey);
    desktop.addEventListener("change", onViewportChange);
    return () => {
      document.removeEventListener("keydown", onKey);
      desktop.removeEventListener("change", onViewportChange);
      document.getElementById(MOBILE_MENU_TRIGGER_ID)?.focus();
    };
  }, [isSidebarMobileOpen, setMobileSidebar]);

  const sections = groupSections(links);

  return (
    <>
      {isSidebarMobileOpen && (
        <div
          onClick={() => toggleMobileSidebar()}
          aria-hidden="true"
          className="fixed inset-0 z-40 bg-black/30 backdrop-blur-sm md:hidden"
        />
      )}

      <aside
        ref={asideRef}
        role={isSidebarMobileOpen ? "dialog" : undefined}
        aria-modal={isSidebarMobileOpen ? true : undefined}
        aria-label={isSidebarMobileOpen ? "منوی پنل مدیریت" : undefined}
        className={cn(
          // Below md this is an overlay drawer sized against the viewport; from
          // md it is a column and must not eat the page.
          "fixed top-0 right-0 z-50 h-full w-[85vw] max-w-72 border-l border-stone-200 dark:border-white/10 transition-all duration-200 motion-reduce:transition-none md:relative md:translate-x-0",
          isSidebarMobileOpen ? "translate-x-0" : "translate-x-full",
          isSidebarFull ? "md:w-64 lg:w-72" : "md:w-20",
        )}
      >
        <button
          ref={closeRef}
          type="button"
          onClick={() => toggleMobileSidebar()}
          aria-label="بستن منو"
          className="md:hidden absolute end-3 top-3 p-2 rounded-lg text-stone-500 hover:text-stone-900 dark:text-stone-400 dark:hover:text-white transition-colors motion-reduce:transition-none cursor-pointer"
        >
          <X className="w-6 h-6" />
        </button>

        <button
          onClick={() => toggleSidebar()}
          aria-label="جمع کردن منو"
          className="hidden md:flex absolute -left-4 top-16 rounded-full border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 shadow-sm min-w-9 h-9 items-center justify-center cursor-pointer"
        >
          <ArrowRightFromLine
            className={cn(
              "text-ink-500 dark:text-ember-100 transition-transform duration-200 motion-reduce:transition-none",
              {
                "rotate-180": !isSidebarFull,
              },
            )}
          />
        </button>

        {/* Budget for the collapsed rail: 80 − 12 (card) − 12 (nav) − 12 (link)
            = 44px for a 36px icon tile. */}
        <div
          className={cn("h-full p-3 md:p-4", !isSidebarFull && "md:p-1.5")}
        >
          <div className="h-full flex flex-col rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm overflow-hidden">
            <div
              className={cn(
                "flex items-center gap-3 shrink-0",
                isSidebarFull ? "p-4" : "p-3 md:p-1.5 md:justify-center",
              )}
            >
              <img
                src={`${import.meta.env.BASE_URL}logo.png`}
                alt="آوید"
                width={60}
                height={40}
                className="h-10 w-[60px] shrink-0"
              />
              <div className={cn("min-w-0", !isSidebarFull && "md:hidden")}>
                <p className="font-extrabold text-stone-900 dark:text-white truncate">
                  آوید
                </p>
                <p className="text-xs text-stone-500 dark:text-stone-400 truncate">
                  پنل مدیریت
                </p>
              </div>
            </div>

            <nav
              className={cn(
                "flex-1 min-h-0 overflow-y-auto overflow-x-hidden pb-3",
                isSidebarFull ? "px-3" : "px-3 md:px-1.5",
              )}
            >
              {sections.map((section) => (
                <div key={section} className="mb-4 last:mb-0">
                  <p
                    className={cn(
                      "px-3 mb-2 text-xs text-stone-500 dark:text-stone-400 whitespace-nowrap",
                      !isSidebarFull && "md:hidden",
                    )}
                  >
                    {section}
                  </p>

                  <ul className="space-y-1">
                    {links
                      .filter((link) => link.section === section)
                      .map((link) => {
                        const active = isActiveLink(pathname, link.href);
                        const Icon = link.icon;

                        return (
                          <li key={link.href}>
                            <NavLink
                              to={link.href}
                              title={isSidebarFull ? undefined : link.label}
                              aria-current={active ? "page" : undefined}
                              className={cn(
                                "group/nav relative flex items-center gap-3 p-2 rounded-xl transition-colors motion-reduce:transition-none active:scale-[0.98] motion-reduce:active:scale-100",
                                !isSidebarFull &&
                                  "md:gap-0 md:justify-center md:p-1.5",
                                active
                                  ? "text-ember-700 dark:text-ember-100"
                                  : "text-stone-600 hover:text-ember-700 hover:bg-stone-100 dark:text-stone-300 dark:hover:text-white dark:hover:bg-white/5",
                              )}
                            >
                              {active && (
                                <span
                                  aria-hidden="true"
                                  className="absolute inset-0 rounded-xl bg-ember-100 dark:bg-ember-500/15 border border-ember-500/20"
                                />
                              )}
                              <span className="relative z-10 shrink-0 w-9 h-9 rounded-xl grid place-items-center">
                                <Icon className="w-5 h-5" />
                              </span>

                              <span
                                className={cn(
                                  "relative z-10 text-sm font-medium truncate",
                                  !isSidebarFull && "md:hidden",
                                )}
                              >
                                {link.label}
                              </span>
                            </NavLink>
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
    </>
  );
}
