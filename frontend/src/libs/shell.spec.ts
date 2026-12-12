import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  canSeeLink,
  countBadgeLabel,
  groupSections,
  isActiveLink,
  mobileTabActive,
  moreTabActive,
  resolveTitle,
} from "./shell";

/**
 * Espresso shell guard.
 * Locks:
 *  - `isActiveLink`: "/dashboard" exact-only, other entries exact-or-parent,
 *    trailing slashes ignored, sibling prefixes never match,
 *  - `resolveTitle`: exact first, else longest parent, else null,
 *  - `groupSections`: order of first appearance, role-agnostic,
 *  - `mobileTabActive` / `moreTabActive`: the bottom bar follows the sidebar
 *    rule and its «بیشتر» link owns every route outside the four primaries
 *    (including the `/dashboard/more` page itself),
 *  - `countBadgeLabel`: null at zero, capped at `۹۹+`, safe on a missing summary,
 *  - no retired v2 token utilities left in the shell owner files (the more
 *    page is an owner file too, so the grep covers it).
 *
 * NOTE: legacy prefixes below are assembled with `+ "-"` so this spec file
 * itself never contains the hyphenated form and stays clean for the
 * acceptance grep over the owner files.
 */

const SRC_ROOT = path.resolve(process.cwd(), "src");

// Retired v2 token prefixes, split so the hyphenated form never appears here.
// `cream-*` is a first-class espresso-theme token now, so it is no longer
// listed: the shell legitimately paints `bg-cream-50` / `text-cream-50`.
const LEGACY_PREFIXES = [
  "bra" + "nd-",
  "dashbo" + "ard-",
  "sa" + "ge-",
  "oran" + "ge-",
  "bl" + "ue-",
];

const OWNER_FILES = [
  path.join(SRC_ROOT, "app", "dashboard", "layout.tsx"),
  path.join(SRC_ROOT, "app", "dashboard", "template.tsx"),
  path.join(SRC_ROOT, "app", "dashboard", "more", "page.tsx"),
  path.join(SRC_ROOT, "components", "dashboard", "Sidebar.tsx"),
  path.join(SRC_ROOT, "components", "dashboard", "DashboardHeader.tsx"),
  path.join(SRC_ROOT, "components", "dashboard", "MobileTabBar.tsx"),
  path.join(SRC_ROOT, "libs", "shell.ts"),
  path.join(SRC_ROOT, "libs", "shell.spec.ts"),
];

const links = [
  {
    href: "/dashboard",
    label: "داشبورد من",
    description: "نمای کلی",
    section: "اصلی",
  },
  {
    href: "/dashboard/menus",
    label: "مدیریت منوها",
    description: "ساخت و ویرایش منوها",
    section: "منو و سفارش",
  },
  {
    href: "/dashboard/menu/create",
    label: "ساخت منو",
    description: "منوی دیجیتال جدید در چند قدم",
    section: "منو و سفارش",
  },
  {
    href: "/dashboard/settings",
    label: "تنظیمات",
    description: "پروفایل و صورت‌حساب",
    section: "مدیریت",
  },
  {
    href: "/dashboard/settings/profile",
    label: "پروفایل",
    description: "مشخصات کسب‌وکار",
    section: "مدیریت",
  },
];

describe("isActiveLink", () => {
  it("matches /dashboard exactly, with or without a trailing slash", () => {
    expect(isActiveLink("/dashboard", "/dashboard")).toBe(true);
    expect(isActiveLink("/dashboard/", "/dashboard")).toBe(true);
    expect(isActiveLink("/dashboard/", "/dashboard/")).toBe(true);
  });

  it("never treats /dashboard as the parent of every page", () => {
    expect(isActiveLink("/dashboard/menus", "/dashboard")).toBe(false);
    expect(isActiveLink("/dashboard/orders", "/dashboard")).toBe(false);
  });

  it("matches other entries exactly or as a parent route", () => {
    expect(isActiveLink("/dashboard/menus", "/dashboard/menus")).toBe(true);
    expect(isActiveLink("/dashboard/menus/", "/dashboard/menus")).toBe(true);
    expect(isActiveLink("/dashboard/menus/123", "/dashboard/menus")).toBe(
      true
    );
  });

  it("rejects sibling prefixes that share characters but not segments", () => {
    expect(isActiveLink("/dashboard/menus-new", "/dashboard/menus")).toBe(
      false
    );
    expect(isActiveLink("/dashboard/orders", "/dashboard/menus")).toBe(false);
  });
});

describe("resolveTitle", () => {
  it("resolves the exact entry first", () => {
    expect(resolveTitle(links, "/dashboard/menus")?.label).toBe(
      "مدیریت منوها"
    );
    expect(resolveTitle(links, "/dashboard")?.label).toBe("داشبورد من");
  });

  it("resolves a detail page to its parent entry", () => {
    expect(resolveTitle(links, "/dashboard/menus/123")?.label).toBe(
      "مدیریت منوها"
    );
  });

  it("prefers the longest matching parent route", () => {
    expect(
      resolveTitle(links, "/dashboard/settings/profile/avatar")?.label
    ).toBe("پروفایل");
    expect(resolveTitle(links, "/dashboard/settings/billing")?.label).toBe(
      "تنظیمات"
    );
  });

  it("ignores trailing slashes when resolving", () => {
    expect(resolveTitle(links, "/dashboard/menus/")?.label).toBe(
      "مدیریت منوها"
    );
  });

  it("returns null when nothing matches (header falls back to dashboard)", () => {
    expect(resolveTitle(links, "/dashboard/unknown")).toBeNull();
    expect(resolveTitle(links, "/dashboard/assistant/xyz")).toBeNull();
    expect(resolveTitle([], "/dashboard/menus")).toBeNull();
  });
});

describe("groupSections", () => {
  it("keeps order of first appearance and drops duplicates", () => {
    expect(groupSections(links)).toEqual(["اصلی", "منو و سفارش", "مدیریت"]);
  });

  it("is role-agnostic: extra fields never change the grouping", () => {
    const withRoles = links.map((link, i) => ({
      ...link,
      role: i % 2 === 0 ? ["user"] : ["employee"],
    }));
    expect(groupSections(withRoles)).toEqual([
      "اصلی",
      "منو و سفارش",
      "مدیریت",
    ]);
  });

  it("returns an empty list for an empty nav", () => {
    expect(groupSections([])).toEqual([]);
  });
});

describe("canSeeLink", () => {
  it("lets an unrestricted entry through for any role", () => {
    expect(canSeeLink({}, undefined)).toBe(true);
    expect(canSeeLink({}, "employee")).toBe(true);
  });

  it("treats a missing role as employee, not unrestricted", () => {
    const employeeOnly = { role: ["employee"] as const };
    expect(canSeeLink(employeeOnly, undefined)).toBe(true);
    expect(canSeeLink(employeeOnly, null)).toBe(true);
  });

  it("hides owner-only entries from an employee with no role on the wire", () => {
    const ownerOnly = { role: ["user", "admin"] as const };
    expect(canSeeLink(ownerOnly, undefined)).toBe(false);
    expect(canSeeLink(ownerOnly, "employee")).toBe(false);
    expect(canSeeLink(ownerOnly, "user")).toBe(true);
    expect(canSeeLink(ownerOnly, "admin")).toBe(true);
  });

  it("keeps the employee-only entries visible (my-shift, pos)", () => {
    const allThree = { role: ["user", "admin", "employee"] as const };
    expect(canSeeLink(allThree, undefined)).toBe(true);
    expect(canSeeLink(allThree, "employee")).toBe(true);
  });
});

describe("mobileTabActive", () => {
  it("matches the primary tabs with the sidebar rule", () => {
    expect(mobileTabActive("/dashboard", "/dashboard")).toBe(true);
    expect(mobileTabActive("/dashboard/", "/dashboard")).toBe(true);
    expect(mobileTabActive("/dashboard/orders", "/dashboard/orders")).toBe(
      true
    );
    expect(mobileTabActive("/dashboard/orders/123", "/dashboard/orders")).toBe(
      true
    );
    expect(mobileTabActive("/dashboard/menus/9", "/dashboard/menus")).toBe(
      true
    );
    expect(mobileTabActive("/dashboard/reports", "/dashboard/reports")).toBe(
      true
    );
  });

  it("never lights the dashboard tab on a child route", () => {
    expect(mobileTabActive("/dashboard/orders", "/dashboard")).toBe(false);
    expect(mobileTabActive("/dashboard/settings", "/dashboard")).toBe(false);
  });
});

describe("moreTabActive", () => {
  const primary = [
    "/dashboard",
    "/dashboard/orders",
    "/dashboard/menus",
    "/dashboard/reports",
  ];

  it("stays inactive on every primary tab and its detail pages", () => {
    expect(moreTabActive("/dashboard", primary)).toBe(false);
    expect(moreTabActive("/dashboard/orders", primary)).toBe(false);
    expect(moreTabActive("/dashboard/menus/42", primary)).toBe(false);
    expect(moreTabActive("/dashboard/reports", primary)).toBe(false);
  });

  it("is active on a «بیشتر» page route", () => {
    expect(moreTabActive("/dashboard/more", primary)).toBe(true);
    expect(moreTabActive("/dashboard/settings/profile", primary)).toBe(true);
    expect(moreTabActive("/dashboard/assistant", primary)).toBe(true);
    expect(moreTabActive("/dashboard/unknown", primary)).toBe(true);
  });

  it("is active when the role filter leaves no primary tab", () => {
    expect(moreTabActive("/dashboard", [])).toBe(true);
  });
});

describe("countBadgeLabel", () => {
  it("returns null when there is nothing to show", () => {
    expect(countBadgeLabel(null)).toBeNull();
    expect(countBadgeLabel(undefined)).toBeNull();
    expect(countBadgeLabel(0)).toBeNull();
    expect(countBadgeLabel(-2)).toBeNull();
    expect(countBadgeLabel(Number.NaN)).toBeNull();
    expect(countBadgeLabel(Number.POSITIVE_INFINITY)).toBeNull();
  });

  it("renders a count up to 99 in Persian digits", () => {
    expect(countBadgeLabel(1)).toBe("۱");
    expect(countBadgeLabel(7)).toBe("۷");
    expect(countBadgeLabel(12)).toBe("۱۲");
    expect(countBadgeLabel(99)).toBe("۹۹");
  });

  it("never leaks Latin digits into a bubble", () => {
    expect(countBadgeLabel(42)).not.toMatch(/[0-9]/);
  });

  it("caps the bubble above 99", () => {
    expect(countBadgeLabel(100)).toBe("۹۹+");
    expect(countBadgeLabel(1234)).toBe("۹۹+");
  });
});

describe("shell owner files carry no legacy v2 tokens", () => {
  it.each(OWNER_FILES)("%s has no legacy token utility", (file) => {
    const content = fs.readFileSync(file, "utf8");
    for (const prefix of LEGACY_PREFIXES) {
      expect(content, `${file} still uses ${prefix}*`).not.toContain(prefix);
    }
  });

  it("main keeps the tab-bar reserve with no p-* shorthand fighting it", () => {
    // The reserve is an in-flow spacer after the page content (in
    // `dashboard/template.tsx`), not a padding on the `main` scroll
    // container: browsers drop a scroll container's `padding-bottom` from
    // the scrollable overflow once the content overflows, and a sibling
    // after the `h-full` wrapper lands above the overflow bottom — both
    // park the last card/button under the fixed bottom bar. A `p-*`
    // shorthand in a later breakpoint (e.g. `sm:p-4`) would equally
    // override a `pb-*` reserve in stylesheet order — gutters must stay
    // per-side.
    const layout = fs.readFileSync(
      path.join(SRC_ROOT, "app", "dashboard", "layout.tsx"),
      "utf8"
    );
    const mainClass = layout.match(/<main className="([^"]*)"/)?.[1];
    expect(mainClass, "dashboard layout must render a <main>").toBeDefined();
    expect(mainClass).not.toContain("pb-[calc");
    expect(mainClass).not.toMatch(/(?:^|\s)(?:sm:|md:|lg:)?p-\d/);
    const template = fs.readFileSync(
      path.join(SRC_ROOT, "app", "dashboard", "template.tsx"),
      "utf8"
    );
    expect(template).toContain(
      'className="h-[calc(5rem_+_env(safe-area-inset-bottom))] md:hidden"'
    );
  });
});
