import { useEffect, type ReactElement } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { LogOut } from "lucide-react";
import { resolveGuardView } from "@/libs/auth-guard";
import { useAuthStore } from "@/stores/auth-store";

/**
 * Route guard for the whole admin panel: valid session +
 * role `admin`. The wire is the same as the frontend's — HttpOnly cookies;
 * /auth/me is the source of truth for the mirror in auth-store.
 */
export default function RequireAuth({ children }: { children: ReactElement }) {
  const { user, pending, error, fetchMe, logout } = useAuthStore();
  const location = useLocation();
  const view = resolveGuardView({ user, pending, error });

  // Only validate when there is no session yet — a fresh login already has
  // the user, and a full reload re-validates against /auth/me.
  useEffect(() => {
    if (!useAuthStore.getState().user) void fetchMe();
  }, [fetchMe]);

  // A transient /auth/me failure must not look like a dead session: keep the
  // user in store and let the operator retry without losing the HttpOnly
  // cookie. Only a 401 clears the session inside fetchMe.
  if (view === "error") {
    return (
      <div className="min-h-dvh grid place-items-center bg-sand-50 dark:bg-night-900 p-4">
        <div className="w-full max-w-md rounded-2xl border border-stone-200 dark:border-white/10 bg-cream-50 dark:bg-night-800 shadow-sm p-6 text-center">
          <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100 mb-2">
            خطای موقتی
          </h2>
          <p className="text-sm text-stone-600 dark:text-stone-300 mb-4">
            {error}
          </p>
          <button
            type="button"
            onClick={() => void fetchMe()}
            className="px-5 py-2 rounded-xl text-sm font-medium bg-ember-500 hover:bg-ember-600 text-white cursor-pointer transition motion-reduce:transition-none"
          >
            تلاش مجدد
          </button>
        </div>
      </div>
    );
  }

  if (view === "checking") {
    return (
      <div className="min-h-dvh grid place-items-center bg-gradient-to-br from-[#f9fafb] via-[#f1f5f9] to-white dark:from-neutral-900 dark:via-neutral-950 dark:to-black">
        <p className="text-sm text-gray-500 dark:text-gray-400">
          در حال بررسی...
        </p>
      </div>
    );
  }

  if (view === "login") {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  if (view === "denied") {
    return (
      <div className="min-h-dvh grid place-items-center bg-gradient-to-br from-[#f9fafb] via-[#f1f5f9] to-white dark:from-neutral-900 dark:via-neutral-950 dark:to-black">
        <div className="rounded-2xl bg-white/60 dark:bg-neutral-900/50 backdrop-blur-lg border border-gray-200 dark:border-neutral-800 shadow-lg p-6 max-w-md text-center">
          <h2 className="text-lg font-bold text-gray-800 dark:text-white mb-2">
            دسترسی ندارید
          </h2>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            این پنل فقط برای مدیران سیستم در دسترس است.
          </p>
          <button
            type="button"
            onClick={() => void logout()}
            className="mt-5 inline-flex items-center justify-center gap-2 px-5 py-2 rounded-xl text-sm font-medium bg-ember-500 hover:bg-ember-600 text-white cursor-pointer transition motion-reduce:transition-none"
          >
            <LogOut size={16} aria-hidden="true" />
            خروج
          </button>
        </div>
      </div>
    );
  }

  return children;
}
