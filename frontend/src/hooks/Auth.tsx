"use client";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { getUser } from "@/store/user/action";
import { getCurrentPlan } from "@/store/subscription/action";
import { logout, setAuthenticated } from "@/store/auth/authSlice";
import { setUser } from "@/store/user/userSlice";
import { isEmployeeRole } from "@/store/user/role";
import { getApiMessage } from "@/libs/api-errors";
import { isSessionDeadError } from "@/libs/session-error";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

const LAST_ROLE_KEY = "avid_last_role";

function readLastRole(): string | null {
  try {
    if (typeof window === "undefined") return null;
    return window.localStorage.getItem(LAST_ROLE_KEY);
  } catch {
    return null;
  }
}

function rememberRole(role: string | undefined) {
  try {
    if (typeof window === "undefined" || !role) return;
    window.localStorage.setItem(LAST_ROLE_KEY, role);
  } catch {
    // Private mode / blocked storage must never break the guard.
  }
}

/**
 * Dashboard session guard.
 *
 * Validates the HttpOnly session cookie against the server on every entry
 * (`GET /user/me`), marks the session authenticated, and loads the owner's
 * plan — employees skip the plan read (their session has no plan snapshot and
 * the call would only paint a 403 into the subscription slice).
 *
 * Unauthenticated visitors are replaced (no history entry, no dashboard
 * flash — the guard renders `null` until the check settles) to the login
 * that matches their last known role: employees to `/employee/login`,
 * everyone else to `/login`.
 */
export default function Auth({ children }: { children: React.ReactNode }) {
  const dispatch = useAppDispatch();
  const router = useRouter();
  const isAuthenticated = useAppSelector((state) => state.auth.isAuthenticated);
  const userRole = useAppSelector((state) => state.user.user?.role);
  const [checked, setChecked] = useState(false);
  const [loginTarget, setLoginTarget] = useState("/login");
  const [authError, setAuthError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    // Capture the pre-check role: a mid-session expiry still has the user in
    // the store, so the guard can send an employee back to the employee login
    // instead of the owner one.
    const stored = readLastRole();
    const preCheckRole =
      userRole ?? (isEmployeeRole(stored) ? "employee" : undefined);
    if (isEmployeeRole(preCheckRole)) setLoginTarget("/employee/login");

    dispatch(getUser())
      .unwrap()
      .then((res) => {
        const envelope = res as { data?: { user?: { role?: string } } };
        const role = envelope?.data?.user?.role;
        rememberRole(role);
        setAuthError(null);
        dispatch(setAuthenticated());
        if (isEmployeeRole(role)) {
          setLoginTarget("/employee/login");
          return;
        }
        setLoginTarget("/login");
        // The signed-in owner's plan once, so every page can gate features
        // and limits locally instead of learning about them from a failed request.
        dispatch(getCurrentPlan());
      })
      .catch((error: unknown) => {
        if (!isSessionDeadError(error)) {
          // A 429/5xx/network failure is transient: the HttpOnly cookie is
          // still valid. Keep the session and offer a retry instead of
          // destroying it (the retry button bumps `attempt` below).
          setAuthError(getApiMessage(error));
          return;
        }
        // 401 survived the interceptor's single refresh-and-retry: the
        // session is genuinely dead, so drop both slices and redirect.
        setAuthError(null);
        const fallbackRole = readLastRole();
        setLoginTarget(
          isEmployeeRole(fallbackRole) ? "/employee/login" : "/login",
        );
        dispatch(logout());
        dispatch(setUser(null));
      })
      .finally(() => setChecked(true));
    // The role is read once per mount on purpose: re-running this effect on
    // every `userRole` change would re-validate the session in a loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch, attempt]);

  useEffect(() => {
    if (checked && !isAuthenticated && !authError) {
      router.replace(loginTarget);
    }
  }, [checked, isAuthenticated, loginTarget, router, authError]);

  if (authError) {
    return (
      <div className="min-h-dvh grid place-items-center bg-sand-50 dark:bg-night-900 p-4">
        <div className="w-full max-w-md rounded-2xl border border-stone-200 dark:border-white/10 bg-cream-50 dark:bg-night-800 shadow-sm p-6 text-center">
          <h1 className="text-lg font-bold text-stone-900 dark:text-stone-100 mb-2">
            خطای موقتی
          </h1>
          <p className="text-sm text-stone-600 dark:text-stone-300 mb-4">
            {authError}
          </p>
          <button
            type="button"
            onClick={() => {
              setAuthError(null);
              setChecked(false);
              setAttempt((value) => value + 1);
            }}
            className="px-5 py-2 rounded-xl text-sm font-medium bg-ember-500 hover:bg-ember-600 text-white cursor-pointer transition motion-reduce:transition-none"
          >
            تلاش مجدد
          </button>
        </div>
      </div>
    );
  }

  if (!checked || !isAuthenticated) return null;

  return children;
}
