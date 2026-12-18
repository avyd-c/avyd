import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  ADMIN_ONLY_MESSAGE,
  isAdminRole,
  resolveGuardView,
  shouldRedirectFromLogin,
  type GuardState,
} from "./auth-guard";

describe("isAdminRole", () => {
  it("accepts only the exact admin role", () => {
    expect(isAdminRole("admin")).toBe(true);
  });

  it.each(["user", "employee", "Admin", "", undefined, null])(
    "rejects role %s",
    (role) => {
      expect(isAdminRole(role)).toBe(false);
    },
  );
});

describe("shouldRedirectFromLogin", () => {
  it("redirects an existing admin session away from the login form", () => {
    expect(shouldRedirectFromLogin({ role: "admin" })).toBe(true);
  });

  it.each([null, { role: "user" }, { role: "employee" }, { role: undefined }])(
    "keeps the login form for %s",
    (user) => {
      expect(shouldRedirectFromLogin(user)).toBe(false);
    },
  );
});

describe("resolveGuardView", () => {
  const admin: GuardState["user"] = { role: "admin" };
  const customer: GuardState["user"] = { role: "user" };

  it("shows the error state for a transient failure with no user", () => {
    expect(
      resolveGuardView({ user: null, pending: true, error: "خطای موقتی" }),
    ).toBe("error");
  });

  it("does not redirect while /auth/me is still pending", () => {
    expect(resolveGuardView({ user: null, pending: true, error: null })).toBe(
      "checking",
    );
  });

  it("redirects to login when there is no session", () => {
    expect(resolveGuardView({ user: null, pending: false, error: null })).toBe(
      "login",
    );
  });

  it("denies a non-admin session instead of rendering the panel", () => {
    expect(
      resolveGuardView({ user: customer, pending: false, error: null }),
    ).toBe("denied");
  });

  it("does not flash a checking state for a non-admin session", () => {
    expect(resolveGuardView({ user: customer, pending: true, error: null })).toBe(
      "denied",
    );
  });

  it("allows an admin already in the store without a checking flash", () => {
    expect(resolveGuardView({ user: admin, pending: true, error: null })).toBe(
      "allow",
    );
  });

  it("allows an admin after validation settles", () => {
    expect(resolveGuardView({ user: admin, pending: false, error: null })).toBe(
      "allow",
    );
  });
});

describe("ADMIN_ONLY_MESSAGE", () => {
  it("is the Persian message shown on login rejection", () => {
    expect(ADMIN_ONLY_MESSAGE).toBe("دسترسی ندارید");
  });
});

describe("RequireAuth denied view", () => {
  it("offers a logout exit instead of a dead-end screen", () => {
    const file = path.resolve(
      process.cwd(),
      "src/components/RequireAuth.tsx",
    );
    const source = fs.readFileSync(file, "utf8");
    const denied = source.slice(
      source.indexOf('if (view === "denied")'),
      source.indexOf("return children;"),
    );
    expect(denied).toContain("void logout()");
    expect(denied).toContain("خروج");
  });
});
