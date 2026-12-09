import { Link } from "react-router-dom";
import type { LucideIcon } from "lucide-react";
import { ADMIN_LINKS } from "@/libs/admin-nav";

interface PlaceholderPageProps {
  title: string;
  description: string;
  icon: LucideIcon;
}

/**
 * DS v3 placeholder for sections without a dedicated backend yet
 * (dashboard overview, content, settings). Same flat Card shell as
 * `UsersPage` — no mocks, no dead buttons, no fake numbers.
 * The dashboard variant links to the seven wired sections; every
 * action is a real `Link`.
 */
export default function PlaceholderPage({
  title,
  description,
  icon: Icon,
}: PlaceholderPageProps) {
  const sections = ADMIN_LINKS.filter((link) => link.href !== "/dashboard");
  const isDashboard = title === "داشبورد";

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6">
        <div className="flex items-center gap-3">
          <span className="w-12 h-12 rounded-2xl bg-ember-100 dark:bg-ember-500/15 text-ember-700 dark:text-ember-100 grid place-items-center shrink-0">
            <Icon className="w-6 h-6" />
          </span>
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-stone-900 dark:text-stone-100 truncate">
              {title}
            </h2>
            <p className="text-sm leading-relaxed text-stone-600 dark:text-stone-300">
              {description}
            </p>
          </div>
        </div>
      </div>

      {isDashboard && (
        <div className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-4 sm:p-6">
          <h2 className="text-lg font-semibold text-stone-900 dark:text-stone-100 mb-4">
            بخش‌های پنل
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {sections.map((link) => {
              const LinkIcon = link.icon;
              return (
                <Link
                  key={link.href}
                  to={link.href}
                  className="flex items-center gap-3 rounded-xl border border-stone-200 dark:border-white/10 p-3 hover:border-ember-500 hover:shadow-sm transition-colors motion-reduce:transition-none"
                >
                  <span className="w-10 h-10 rounded-xl bg-ember-100 dark:bg-ember-500/15 text-ember-700 dark:text-ember-100 grid place-items-center shrink-0">
                    <LinkIcon className="w-5 h-5" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-stone-900 dark:text-stone-100 truncate">
                      {link.label}
                    </span>
                    <span className="block text-xs text-stone-500 dark:text-stone-400 truncate">
                      {link.description}
                    </span>
                  </span>
                </Link>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
