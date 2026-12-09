import { describe, it, expect } from "vitest";
import { isAuthEndpoint, shouldAttemptRefresh } from "./axios";

describe("isAuthEndpoint", () => {
  it("matches every login/session endpoint", () => {
    expect(isAuthEndpoint("/auth/login-with-password")).toBe(true);
    expect(isAuthEndpoint("/auth/login-with-otp")).toBe(true);
    expect(isAuthEndpoint("/auth/employee-login")).toBe(true);
    expect(isAuthEndpoint("/auth/send-otp")).toBe(true);
    expect(isAuthEndpoint("/auth/forgot-password")).toBe(true);
    expect(isAuthEndpoint("/auth/refresh")).toBe(true);
  });

  it("matches full URLs and the /api prefix", () => {
    expect(isAuthEndpoint("/api/auth/login-with-password")).toBe(true);
    expect(isAuthEndpoint("http://localhost:5000/auth/employee-login")).toBe(
      true
    );
    expect(
      isAuthEndpoint("http://localhost:5000/api/auth/refresh")
    ).toBe(true);
  });

  it("leaves business routes alone", () => {
    expect(isAuthEndpoint("/order/create")).toBe(false);
    expect(isAuthEndpoint("/user/me")).toBe(false);
    expect(isAuthEndpoint("/auth/me")).toBe(false);
  });

  it("does not match lookalike paths", () => {
    expect(isAuthEndpoint("/auth/login-with-password-extra")).toBe(false);
    expect(isAuthEndpoint("/auth/refresher")).toBe(false);
    expect(isAuthEndpoint("")).toBe(false);
  });

  it("rejects non-string urls", () => {
    expect(isAuthEndpoint(undefined)).toBe(false);
    expect(isAuthEndpoint(null)).toBe(false);
    expect(isAuthEndpoint(42)).toBe(false);
  });
});

describe("shouldAttemptRefresh", () => {
  it("never refreshes a login 401 (wrong password is the answer)", () => {
    expect(
      shouldAttemptRefresh(401, "/auth/login-with-password", undefined, false)
    ).toBe(false);
    expect(
      shouldAttemptRefresh(401, "/auth/login-with-otp", undefined, false)
    ).toBe(false);
    expect(
      shouldAttemptRefresh(401, "/auth/employee-login", undefined, false)
    ).toBe(false);
  });

  it("never refreshes the refresh request itself", () => {
    expect(
      shouldAttemptRefresh(401, "/auth/refresh", undefined, false)
    ).toBe(false);
  });

  it("never refreshes public routes", () => {
    expect(
      shouldAttemptRefresh(
        401,
        "/order/public/track/64f1a2b3c4d5e6f7a8b9c0d1",
        undefined,
        false
      )
    ).toBe(false);
    expect(
      shouldAttemptRefresh(401, "/menu/public/cafe-north", undefined, false)
    ).toBe(false);
  });

  it("does not retry a request that already retried", () => {
    expect(shouldAttemptRefresh(401, "/order/create", true, false)).toBe(
      false
    );
  });

  it("ignores non-401 statuses", () => {
    expect(shouldAttemptRefresh(429, "/order/create", undefined, false)).toBe(
      false
    );
    expect(shouldAttemptRefresh(500, "/order/create", undefined, false)).toBe(
      false
    );
    expect(
      shouldAttemptRefresh(undefined, "/order/create", undefined, false)
    ).toBe(false);
  });

  it("never refreshes when the url is unknown", () => {
    expect(shouldAttemptRefresh(401, undefined, undefined, false)).toBe(false);
  });

  it("stays dead once the session is dead", () => {
    expect(shouldAttemptRefresh(401, "/order/create", undefined, true)).toBe(
      false
    );
  });

  it("refreshes a normal authenticated 401 exactly once", () => {
    expect(shouldAttemptRefresh(401, "/order/create", undefined, false)).toBe(
      true
    );
    expect(shouldAttemptRefresh(401, "/user/me", false, false)).toBe(true);
  });
});
