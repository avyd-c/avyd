import { loginHref } from "@/features/auth/return-to";
import { isSessionDeadError } from "@/libs/session-error";

/**
 * The two decisions behind the pricing checkout, kept pure and out of the
 * page:
 *
 * - a guest must log in before a purchase is attempted at all, so `POST
 *   /subscription/purchase` (and its refresh interceptor) never runs;
 * - a purchase rejected with 401 means the session died mid-click (the
 *   interceptor already spent its single refresh), not that the plan is
 *   unbuyable.
 *
 * Both route to the login page with pricing as the return target, so the
 * technical «توکن تازه‌سازی یافت نشد» message can never surface on this path.
 */
export const PRICING_PATH = "/pricing";

export type PurchaseStart =
  | { action: "purchase" }
  | { action: "login"; href: string };

export function purchaseStart(
  isAuthenticated: boolean,
  returnTo: string = PRICING_PATH
): PurchaseStart {
  return isAuthenticated
    ? { action: "purchase" }
    : { action: "login", href: loginHref(returnTo) };
}

export type PurchaseFailure =
  | { action: "error" }
  | { action: "login"; href: string };

export function purchaseFailure(
  error: unknown,
  returnTo: string = PRICING_PATH
): PurchaseFailure {
  return isSessionDeadError(error)
    ? { action: "login", href: loginHref(returnTo) }
    : { action: "error" };
}
