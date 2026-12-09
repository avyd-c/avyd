import { describe, expect, it } from "vitest";
import {
  DASHBOARD_HREF,
  LOGIN_HREF,
  SIGNED_IN_CTA_LABEL,
  SIGNED_OUT_CTA_LABEL,
  authCtaTarget,
} from "./cta";

describe("authCtaTarget", () => {
  it("sends a signed-out visitor to the login page with the auth pill label", () => {
    const target = authCtaTarget(false);

    expect(target).toEqual({
      href: LOGIN_HREF,
      label: "ورود | ثبت‌نام",
    });
    expect(target.href).toBe("/login");
    expect(target.label).toBe(SIGNED_OUT_CTA_LABEL);
  });

  it("sends a signed-in visitor to the dashboard instead of the login form", () => {
    const target = authCtaTarget(true);

    expect(target).toEqual({
      href: DASHBOARD_HREF,
      label: "داشبورد من",
    });
    expect(target.href).toBe("/dashboard");
    expect(target.label).toBe(SIGNED_IN_CTA_LABEL);
  });

  it("keeps the half-space in the signed-out label (ثبت‌نام)", () => {
    // A plain space here would render «ثبت نام» and break the copy.
    expect(SIGNED_OUT_CTA_LABEL).toBe("ورود | ثبت\u200cنام");
    expect(SIGNED_OUT_CTA_LABEL).not.toContain("ثبت نام");
  });
});
