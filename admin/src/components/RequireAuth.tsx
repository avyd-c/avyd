import { useEffect, type ReactElement } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useAuthStore } from "@/stores/auth-store";

/**
 * Route guard for the whole admin panel: valid session +
 * role `admin`. The wire is the same as the frontend's — HttpOnly cookies;
 * /auth/me is the source of truth for the mirror in auth-store.
 */
export default function RequireAuth({ children }: { children: ReactElement }) {
  const { user, pending, fetchMe } = useAuthStore();
  const location = useLocation();

  // Only validate when there is no session yet — a fresh login already has
  // the user, and a full reload re-validates against /auth/me.
  useEffect(() => {
    if (!useAuthStore.getState().user) void fetchMe();
  }, [fetchMe]);

  if (pending && !user) {
    return (
      <div className="min-h-dvh grid place-items-center bg-gradient-to-br from-[#f9fafb] via-[#f1f5f9] to-white dark:from-neutral-900 dark:via-neutral-950 dark:to-black">
        <p className="text-sm text-gray-500 dark:text-gray-400">
          در حال بررسی...
        </p>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  if (user.role !== "admin") {
    return (
      <div className="min-h-dvh grid place-items-center bg-gradient-to-br from-[#f9fafb] via-[#f1f5f9] to-white dark:from-neutral-900 dark:via-neutral-950 dark:to-black">
        <div className="rounded-2xl bg-white/60 dark:bg-neutral-900/50 backdrop-blur-lg border border-gray-200 dark:border-neutral-800 shadow-lg p-6 max-w-md text-center">
          <h2 className="text-lg font-bold text-gray-800 dark:text-white mb-2">
            دسترسی ندارید
          </h2>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            این پنل فقط برای مدیران سیستم در دسترس است.
          </p>
        </div>
      </div>
    );
  }

  return children;
}
