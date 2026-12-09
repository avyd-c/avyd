import { describe, it, expect } from "vitest";
import { isPublicRequest } from "./axios";

describe("isPublicRequest", () => {
  it("exempts every public order route from the 401-refresh retry", () => {
    expect(isPublicRequest("/order/public/cancel")).toBe(true);
    expect(isPublicRequest("/order/public/track/64f1a2b3c4d5e6f7a8b9c0d1")).toBe(
      true
    );
    expect(isPublicRequest("/order/public/some-slug")).toBe(true);
  });

  it("exempts the public menu route", () => {
    expect(isPublicRequest("/menu/public/cafe-north")).toBe(true);
  });

  it("keeps authenticated routes on the refresh path", () => {
    expect(isPublicRequest("/order/create")).toBe(false);
    expect(isPublicRequest("/order/64f1a2b3c4d5e6f7a8b9c0d1")).toBe(false);
    expect(isPublicRequest("/orders")).toBe(false);
    expect(isPublicRequest("/auth/refresh")).toBe(false);
  });

  it("rejects non-string urls", () => {
    expect(isPublicRequest(undefined)).toBe(false);
    expect(isPublicRequest(null)).toBe(false);
    expect(isPublicRequest(42)).toBe(false);
  });

  it("does not match the prefixes mid-path", () => {
    expect(isPublicRequest("/api/order/public/cancel")).toBe(false);
  });
});
