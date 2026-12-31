/**
 * Dashboard shell pure helpers (espresso shell).
 * Nav matching + section grouping shared by `Sidebar`, `DashboardHeader`,
 * `MobileTabBar` and the `/dashboard/more` page. No JSX, no I/O — safe for vitest.
 */

import { formatNumber } from "./price";
import {
  canUseCapability,
  type EmployeeCapability,
} from "@/features/employee/capabilities";

export interface ShellNavLink {
  href: string;
  label: string;
  description: string;
  section: string;
}

export interface ShellTitleLink {
  href: string;
  label: string;
  description: string;
}

/** Trailing slashes never affect a match: "/dashboard/" is "/dashboard". */
function normalizePath(path: string): string {
  if (path.length > 1) return path.replace(/\/+$/, "");
  return path;
}

/**
 * Active test for one nav entry.
 * "/dashboard" is exact only (it is a prefix of everything below it);
 * every other entry is exact or a parent route ("/dashboard/menus/123").
 */
export function isActiveLink(pathname: string, href: string): boolean {
  const current = normalizePath(pathname);
  const target = normalizePath(href);
  if (target === "/dashboard") return current === "/dashboard";
  return current === target || current.startsWith(target + "/");
}

/**
 * Title resolution for the header: the exact entry first, else the longest
 * matching parent route, else null (the header falls back to the dashboard
 * title). Earlier entries win length ties so grouped duplicates stay stable.
 */
export function resolveTitle<T extends ShellTitleLink>(
  links: T[],
  pathname: string
): T | null {
  const current = normalizePath(pathname);
  const exact = links.find((link) => normalizePath(link.href) === current);
  if (exact) return exact;
  let best: T | null = null;
  let bestLength = -1;
  for (const link of links) {
    const target = normalizePath(link.href);
    if (target === "/dashboard") continue;
    if (current.startsWith(target + "/") && target.length > bestLength) {
      best = link;
      bestLength = target.length;
    }
  }
  return best;
}

/**
 * Section names in order of first appearance, so the nav reads top-down.
 * Role filtering happens before this call — grouping itself is role-agnostic.
 */
export function groupSections<T extends Pick<ShellNavLink, "section">>(
  links: T[]
): string[] {
  return [...new Set(links.map((link) => link.section))];
}

/** Roles the dashboard understands, mirroring the JWT claim. */
export type NavRole = "user" | "admin" | "employee";

/**
 * Whether a session may see a nav entry. The role filter runs first; then an
 * entry's optional capability is checked against the employee's grants
 * (owner/admin bypass it, and missing grants mean hidden).
 *
 * A missing role (e.g. a partial store row) still means employee here, not
 * "unrestricted", so a missing field can never widen access. The API enforces
 * the same split; this is only what gets painted.
 */
export function canSeeLink(
  link: { role?: readonly NavRole[]; capability?: EmployeeCapability },
  role: string | null | undefined,
  permissions?: readonly unknown[] | null
): boolean {
  if (link.role) {
    const effective: NavRole =
      role === "user" || role === "admin" || role === "employee"
        ? role
        : "employee";
    if (!link.role.includes(effective)) return false;
  }
  if (!link.capability) return true;
  // Owner/admin bypass capability checks; employees (and a missing role,
  // matching the role rule above) need the exact grant. No grant → hidden.
  return canUseCapability({ role, permissions }, link.capability);
}

/**
 * Active test for one bottom-bar tab. The mobile tabs are destinations, not
 * sections, so they follow the sidebar's rule exactly: `/dashboard` is exact,
 * every other tab owns itself and its detail pages.
 */
export function mobileTabActive(pathname: string, href: string): boolean {
  return isActiveLink(pathname, href);
}

/**
 * The «بیشتر» tab is active on every route the primary tabs do not own — a
 * settings or inventory page lives on the «بیشتر» page, and the bar must still
 * show the owner where they are instead of leaving every tab dim.
 */
export function moreTabActive(
  pathname: string,
  primaryHrefs: readonly string[]
): boolean {
  return !primaryHrefs.some((href) => mobileTabActive(pathname, href));
}

/**
 * Bubble text for a counter (orders, unread messages). `null` means "no
 * bubble": the summary can be absent while the shell renders, and a zero is
 * not worth a red dot. Above 99 the bubble caps so a long queue never widens
 * it or wraps the tab label.
 *
 * A count is a display number, so it is printed in Persian digits through
 * `formatNumber` like every other read-only number in the UI. Latin digits
 * stay only for codes, ids, phone numbers and chart axes.
 */
export function countBadgeLabel(
  count: number | null | undefined
): string | null {
  if (typeof count !== "number" || !Number.isFinite(count) || count <= 0) {
    return null;
  }
  return count > 99 ? "۹۹+" : formatNumber(count);
}

/**
 * Accessible name of the sidebar collapse toggle. It describes the next
 * action, not the current state: a collapsed rail offers «باز کردن منو» and an
 * expanded one «جمع کردن منو», so a screen reader never hears "collapse" on a
 * button that expands.
 */
export function sidebarToggleLabel(isFull: boolean): string {
  return isFull ? "جمع کردن منو" : "باز کردن منو";
}

/**
 * Destination hrefs of the object entries in a nav source
 * (`href: "/dashboard/..."`). Only array data counts as nav; a JSX link
 * (`href="..."`) is a card or a profile shortcut and is deliberately not part
 * of the phone's nav ownership. The nav arrays hold JSX icons, so the source is
 * read as text instead of imported.
 */
export function declaredNavHrefs(source: string): string[] {
  return [...source.matchAll(/href: "([^"]+)"/g)].map((match) => match[1]);
}

/**
 * The hrefs a secondary surface («بیشتر») owns: everything the primary
 * surfaces (bottom tab bar, prominent cards) do not already own. The caller's
 * order survives, so the section ordering is kept.
 */
export function unownedHrefs(
  hrefs: readonly string[],
  ownedHrefs: readonly string[]
): string[] {
  return hrefs.filter((href) => !ownedHrefs.includes(href));
}

/**
 * The assistant is a focused full-screen chat on the phone: it owns the
 * whole visible height, so the fixed bottom tab bar (and its in-flow
 * reserve) is hidden there — and only there. Every other route keeps the
 * bar exactly as before.
 */
export function isAssistantChatPath(pathname: string): boolean {
  const current = normalizePath(pathname);
  return (
    current === "/dashboard/assistant" ||
    current.startsWith("/dashboard/assistant/")
  );
}

/** Whether the mobile bottom bar must stay out of this route. */
export function shouldHideMobileTabBar(pathname: string): boolean {
  return isAssistantChatPath(pathname);
}
