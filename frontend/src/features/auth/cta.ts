/**
 * The public marketing CTA is one target, decided by the session alone: a
 * visitor with no session signs up (or logs back in) through `/login`, an
 * authenticated visitor never sees the auth form again and goes straight to
 * the dashboard. Pure so the decision is testable without React or Redux.
 */
export const LOGIN_HREF = "/login";
export const DASHBOARD_HREF = "/dashboard";
export const SIGNED_OUT_CTA_LABEL = "ورود | ثبت‌نام";
export const SIGNED_IN_CTA_LABEL = "داشبورد من";

export interface AuthCtaTarget {
  href: string;
  label: string;
}

export function authCtaTarget(isAuthenticated: boolean): AuthCtaTarget {
  return isAuthenticated
    ? { href: DASHBOARD_HREF, label: SIGNED_IN_CTA_LABEL }
    : { href: LOGIN_HREF, label: SIGNED_OUT_CTA_LABEL };
}
