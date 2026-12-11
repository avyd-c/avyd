import { describe, expect, it } from "vitest";
import {
  buyButtonState,
  canStartPurchase,
  type InFlightPlan,
} from "./purchase-lock";

describe("canStartPurchase", () => {
  it("lets the first purchase start", () => {
    expect(canStartPurchase(null)).toBe(true);
  });

  it("blocks a second purchase while one is in flight", () => {
    expect(canStartPurchase("plan-plus")).toBe(false);
    expect(canStartPurchase("plan-pro")).toBe(false);
  });
});

describe("buyButtonState", () => {
  it("enables every buy button when nothing is in flight", () => {
    expect(buyButtonState(null, "plan-plus")).toEqual({
      disabled: false,
      pending: false,
    });
    expect(buyButtonState(null, "plan-pro")).toEqual({
      disabled: false,
      pending: false,
    });
  });

  it("disables every buy button, not only the clicked plan", () => {
    expect(buyButtonState("plan-plus", "plan-plus")).toEqual({
      disabled: true,
      pending: true,
    });
    expect(buyButtonState("plan-plus", "plan-pro")).toEqual({
      disabled: true,
      pending: false,
    });
  });

  it("walks one purchase from idle to settled", () => {
    let inFlight: InFlightPlan = null;
    expect(canStartPurchase(inFlight)).toBe(true);

    inFlight = "plan-plus"; // handleBuy set the lock
    expect(canStartPurchase(inFlight)).toBe(false); // second click ignored
    expect(buyButtonState(inFlight, "plan-pro").disabled).toBe(true);

    inFlight = null; // finally, on success and error alike
    expect(canStartPurchase(inFlight)).toBe(true);
    expect(buyButtonState(inFlight, "plan-pro").disabled).toBe(false);
  });
});
