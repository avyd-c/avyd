import { describe, expect, it } from "vitest";
import { isAuthEndpoint } from "./api";

const AUTH_PATHS = [
  "/auth/login-with-password",
  "/auth/login-with-otp",
  "/auth/employee-login",
  "/auth/send-otp",
  "/auth/forgot-password",
  "/auth/refresh",
];

describe("isAuthEndpoint", () => {
  it("returns true for the six auth endpoints", () => {
    for (const path of AUTH_PATHS) {
      expect(isAuthEndpoint(path)).toBe(true);
    }
  });

  it("returns true for /api-prefixed variants", () => {
    for (const path of AUTH_PATHS) {
      expect(isAuthEndpoint(`/api${path}`)).toBe(true);
    }
  });

  it("returns true for absolute URL variants", () => {
    expect(isAuthEndpoint("http://localhost:5000/auth/login-with-password")).toBe(true);
    expect(isAuthEndpoint("https://example.com/api/auth/refresh")).toBe(true);
    expect(isAuthEndpoint("https://example.com/api/auth/send-otp?foo=bar")).toBe(true);
  });

  it("returns false for authenticated endpoints", () => {
    expect(isAuthEndpoint("/auth/me")).toBe(false);
    expect(isAuthEndpoint("/api/auth/me")).toBe(false);
    expect(isAuthEndpoint("/admin/users")).toBe(false);
    expect(isAuthEndpoint("/admin/user/123")).toBe(false);
  });

  it("does not match lookalike paths", () => {
    expect(isAuthEndpoint("/auth/login-with-password-extra")).toBe(false);
    expect(isAuthEndpoint("/auth/refresher")).toBe(false);
    expect(isAuthEndpoint("")).toBe(false);
  });

  it("returns false for non-string input", () => {
    expect(isAuthEndpoint(undefined)).toBe(false);
    expect(isAuthEndpoint(null)).toBe(false);
    expect(isAuthEndpoint(123)).toBe(false);
  });
});
