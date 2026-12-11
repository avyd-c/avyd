import { describe, expect, it } from "vitest";
import { DASHBOARD_HREF } from "./cta";
import { LOGIN_PATH, loginHref, postLoginHref, safeReturnTo } from "./return-to";

describe("safeReturnTo", () => {
  it("accepts an internal path and keeps its query", () => {
    expect(safeReturnTo("/pricing")).toBe("/pricing");
    expect(safeReturnTo("/pricing?duration=6")).toBe("/pricing?duration=6");
  });

  it("normalizes the path instead of trusting it verbatim", () => {
    expect(safeReturnTo("/pricing/../dashboard?x=1#top")).toBe(
      "/dashboard?x=1#top"
    );
  });

  it("rejects empty, relative and absolute targets", () => {
    expect(safeReturnTo(null)).toBeNull();
    expect(safeReturnTo(undefined)).toBeNull();
    expect(safeReturnTo("")).toBeNull();
    expect(safeReturnTo("pricing")).toBeNull();
    expect(safeReturnTo("https://evil.example/pricing")).toBeNull();
    expect(safeReturnTo("javascript:alert(1)")).toBeNull();
  });

  it("rejects protocol-relative and backslash variants", () => {
    // Browsers fold `\` into `/` for http(s), so `/\evil.example` would
    // otherwise leave the site.
    expect(safeReturnTo("//evil.example")).toBeNull();
    expect(safeReturnTo("/\\evil.example")).toBeNull();
  });

  it("rejects a path that normalizes back to protocol-relative", () => {
    // `new URL("/..//evil.example", base)` keeps our origin but normalizes
    // the pathname to `//evil.example`, which the browser treats as another
    // host. It must never reach router.replace.
    expect(safeReturnTo("/..//evil.example")).toBeNull();
  });
});

describe("loginHref", () => {
  it("encodes the return target as next", () => {
    expect(loginHref("/pricing")).toBe(`${LOGIN_PATH}?next=%2Fpricing`);
    expect(loginHref("/pricing?duration=6")).toBe(
      `${LOGIN_PATH}?next=%2Fpricing%3Fduration%3D6`
    );
  });

  it("drops an unsafe target and falls back to the plain login page", () => {
    expect(loginHref()).toBe(LOGIN_PATH);
    expect(loginHref(null)).toBe(LOGIN_PATH);
    expect(loginHref("//evil.example")).toBe(LOGIN_PATH);
  });
});

describe("postLoginHref", () => {
  it("returns to the requested internal page", () => {
    expect(postLoginHref("/pricing?duration=6")).toBe("/pricing?duration=6");
  });

  it("falls back to the dashboard without a usable target", () => {
    expect(postLoginHref(null)).toBe(DASHBOARD_HREF);
    expect(postLoginHref("https://evil.example")).toBe(DASHBOARD_HREF);
    expect(postLoginHref("/..//evil.example")).toBe(DASHBOARD_HREF);
  });

  it("never sends an authenticated user back to the login page", () => {
    expect(postLoginHref("/login")).toBe(DASHBOARD_HREF);
    expect(postLoginHref("/login/")).toBe(DASHBOARD_HREF);
    expect(postLoginHref("/login?next=/pricing")).toBe(DASHBOARD_HREF);
  });
});
