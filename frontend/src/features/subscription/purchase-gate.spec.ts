import { describe, expect, it } from "vitest";
import { purchaseFailure, purchaseStart } from "./purchase-gate";

const LOGIN_TO_PRICING = "/login?next=%2Fpricing";

describe("purchaseStart", () => {
  it("sends a guest to login with pricing as the return target", () => {
    expect(purchaseStart(false)).toEqual({
      action: "login",
      href: LOGIN_TO_PRICING,
    });
  });

  it("lets an authenticated owner start the existing purchase flow", () => {
    expect(purchaseStart(true)).toEqual({ action: "purchase" });
  });

  it("keeps the current pricing query in the return target", () => {
    expect(purchaseStart(false, "/pricing?duration=6")).toEqual({
      action: "login",
      href: "/login?next=%2Fpricing%3Fduration%3D6",
    });
  });
});

describe("purchaseFailure", () => {
  it("routes a dead session to login instead of showing the auth message", () => {
    // `handleError` rejects with the envelope itself; statusCode is 401.
    expect(
      purchaseFailure({
        statusCode: 401,
        success: false,
        message: "توکن تازه‌سازی یافت نشد",
      })
    ).toEqual({ action: "login", href: LOGIN_TO_PRICING });
  });

  it("recognizes an axios-shaped 401 too", () => {
    expect(purchaseFailure({ response: { status: 401 } })).toEqual({
      action: "login",
      href: LOGIN_TO_PRICING,
    });
  });

  it("keeps a domain rejection on the toast path", () => {
    // e.g. the plan is not purchasable: the server's Persian message must show.
    expect(
      purchaseFailure({
        statusCode: 400,
        success: false,
        message: "این پلن قابل خرید نیست",
      })
    ).toEqual({ action: "error" });
    expect(purchaseFailure({ response: { status: 403 } })).toEqual({
      action: "error",
    });
  });

  it("does not treat a network failure as a dead session", () => {
    expect(purchaseFailure(new Error("Network Error"))).toEqual({
      action: "error",
    });
    expect(purchaseFailure(null)).toEqual({ action: "error" });
  });

  it("keeps rate-limit and server failures on the toast path", () => {
    expect(purchaseFailure({ statusCode: 429 })).toEqual({ action: "error" });
    expect(purchaseFailure({ statusCode: 502 })).toEqual({ action: "error" });
  });
});
