/** Pure role/decision helpers shared by the login flow and the route guard. */

/** Only platform operators may enter the admin panel. */
export const ADMIN_ROLE = "admin";
export const ADMIN_ONLY_MESSAGE = "دسترسی ندارید";

export function isAdminRole(role: unknown): boolean {
  return role === ADMIN_ROLE;
}

export interface GuardState {
  user: { role?: unknown } | null;
  pending: boolean;
  error: string | null;
}

export type GuardView = "error" | "checking" | "login" | "denied" | "allow";

/**
 * Decision behind RequireAuth. Order matters: a transient /auth/me failure or
 * an in-flight validation must never be mistaken for a dead or foreign session
 * and redirect the operator prematurely.
 */
export function resolveGuardView({
  user,
  pending,
  error,
}: GuardState): GuardView {
  if (error && !user) return "error";
  if (pending && !user) return "checking";
  if (!user) return "login";
  return isAdminRole(user.role) ? "allow" : "denied";
}
