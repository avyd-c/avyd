"use client";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { getUser } from "@/store/user/action";
import { getCurrentPlan } from "@/store/subscription/action";
import { logout, setAuthenticated } from "@/store/auth/authSlice";
import { setUser } from "@/store/user/userSlice";
import { isEmployeeRole } from "@/store/user/role";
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
      // A non-401 failure (429/5xx/network) never reaches handleError's
      // logout, but the persisted `isAuthenticated` flag may still be true
      // from a previous session — clear both slices so the guard below
      // redirects to login instead of rendering a half-authenticated
      // dashboard.
      .catch(() => {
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
  }, [dispatch]);

  useEffect(() => {
    if (checked && !isAuthenticated) router.replace(loginTarget);
  }, [checked, isAuthenticated, loginTarget, router]);

  if (!checked || !isAuthenticated) return null;

  return children;
}
