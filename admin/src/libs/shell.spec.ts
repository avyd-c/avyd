import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { groupSections, isActiveLink, resolveTitle } from "./shell";

const LINKS = [
  { href: "/dashboard", label: "dashboard", section: "manage" },
  { href: "/users", label: "users", section: "manage" },
  { href: "/users/new", label: "new user", section: "manage" },
  { href: "/plans", label: "plans", section: "billing" },
] as const;

const links = [...LINKS];

describe("isActiveLink", () => {
  it("matches the exact href", () => {
    expect(isActiveLink("/users", "/users")).toBe(true);
  });

  it("matches a child path of the href", () => {
    expect(isActiveLink("/users/12", "/users")).toBe(true);
  });

  it("does not match a sibling that only shares a prefix", () => {
    expect(isActiveLink("/users2", "/users")).toBe(false);
  });

  it("does not match an unrelated path", () => {
    expect(isActiveLink("/plans", "/users")).toBe(false);
  });
});

describe("resolveTitle", () => {
  it("resolves the exact match", () => {
    expect(resolveTitle(links, "/plans")?.label).toBe("plans");
  });

  it("prefers the exact match over a parent", () => {
    expect(resolveTitle(links, "/users/new")?.label).toBe("new user");
  });

  it("falls back to the parent link for a child path", () => {
    expect(resolveTitle(links, "/users/12")?.label).toBe("users");
  });

  it("prefers the longest matching parent", () => {
    const nested = [
      { href: "/a", label: "a", section: "s" },
      { href: "/a/b", label: "ab", section: "s" },
    ];
    expect(resolveTitle(nested, "/a/b/c")?.label).toBe("ab");
  });

  it("returns null when nothing matches", () => {
    expect(resolveTitle(links, "/nope")).toBeNull();
  });
});

describe("groupSections", () => {
  it("returns sections in order of first appearance without duplicates", () => {
    expect(groupSections(links)).toEqual(["manage", "billing"]);
  });

  it("returns an empty list for no links", () => {
    expect(groupSections([])).toEqual([]);
  });
});

describe("shell owner files", () => {
  it("leave no legacy color utilities (stone/ember/ink/night only)", () => {
    const src = path.resolve(process.cwd(), "src");
    const ownerFiles = [
      path.join(src, "components", "admin", "AdminLayout.tsx"),
      path.join(src, "components", "admin", "Sidebar.tsx"),
      path.join(src, "components", "admin", "AdminHeader.tsx"),
      path.join(src, "libs", "shell.ts"),
      path.join(src, "libs", "shell.spec.ts"),
    ];
    // Split so the hyphenated form never appears literally in this file.
    const forbidden = [
      "ora" + "nge-",
      "bl" + "ue-",
      "gr" + "ay-",
      "neut" + "ral-",
    ];
    const hits: string[] = [];
    for (const file of ownerFiles) {
      const text = fs.readFileSync(file, "utf8");
      for (const prefix of forbidden) {
        if (text.includes(prefix)) {
          hits.push(`${path.relative(src, file)}: ${prefix}`);
        }
      }
    }
    expect(hits).toEqual([]);
  });
});
