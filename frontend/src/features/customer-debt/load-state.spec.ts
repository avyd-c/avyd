import { describe, it, expect } from "vitest";
import {
  DEBTS_ERROR_FALLBACK,
  classifyDebtsResult,
  debtsErrorMessage,
  debtsFailureView,
  initialDebtsView,
} from "./load-state";

const envelope = (overrides: Record<string, unknown> = {}) => ({
  statusCode: 403,
  success: false,
  message: "پلن فعلی شما امکان این عملیات را نمی‌دهد. برای ادامه، پلن خود را ارتقا دهید.",
  data: null,
  ...overrides,
});

describe("classifyDebtsResult", () => {
  it("is ready when the thunk succeeded", () => {
    expect(classifyDebtsResult({ ok: true })).toEqual({ status: "ready" });
  });

  it("maps a 403 plan-limit envelope to the upgrade state", () => {
    expect(
      classifyDebtsResult({
        ok: false,
        error: envelope({ requiredPlan: "plus" }),
      }),
    ).toEqual({ status: "plan-limit", requiredPlan: "plus" });
  });

  it("keeps a null requiredPlan (already on the top plan)", () => {
    expect(
      classifyDebtsResult({
        ok: false,
        error: envelope({ requiredPlan: null }),
      }),
    ).toEqual({ status: "plan-limit", requiredPlan: null });
  });

  it("reads the plan limit from an axios-wrapped envelope too", () => {
    const err = { response: { status: 403, data: envelope({ requiredPlan: "pro" }) } };
    expect(classifyDebtsResult({ ok: false, error: err })).toEqual({
      status: "plan-limit",
      requiredPlan: "pro",
    });
  });

  it("never treats the plan-limit message alone as a plan limit", () => {
    // Exact server copy, but no `requiredPlan`: the message is translated and
    // must never drive the decision.
    const message =
      "پلن فعلی شما امکان این عملیات را نمی‌دهد. برای ادامه، پلن خود را ارتقا دهید.";
    expect(
      classifyDebtsResult({ ok: false, error: envelope({ message }) }),
    ).toEqual({ status: "error", message });
  });

  it("treats a 403 without requiredPlan as a plain error", () => {
    const message = "شما به این بخش دسترسی ندارید.";
    expect(
      classifyDebtsResult({
        ok: false,
        error: envelope({ statusCode: 403, message }),
      }),
    ).toEqual({ status: "error", message });
  });

  it("never renders the raw thunk status word", () => {
    // The slice stores `action.error`, i.e. a SerializedError: `message` is
    // the literal status word, not a server message.
    const serialized = { name: "Error", message: "Rejected" };
    expect(classifyDebtsResult({ ok: false, error: serialized })).toEqual({
      status: "error",
      message: DEBTS_ERROR_FALLBACK,
    });
  });

  it("never renders an English transport message", () => {
    expect(
      classifyDebtsResult({ ok: false, error: new Error("Network Error") }),
    ).toEqual({ status: "error", message: DEBTS_ERROR_FALLBACK });
  });

  it("keeps a Persian server message for other failures", () => {
    expect(
      classifyDebtsResult({
        ok: false,
        error: envelope({ statusCode: 500, message: "خطای سرور رخ داد." }),
      }),
    ).toEqual({ status: "error", message: "خطای سرور رخ داد." });
  });

  it("falls back to Persian when the envelope message is English", () => {
    expect(
      classifyDebtsResult({
        ok: false,
        error: envelope({ statusCode: 500, message: "Internal server error" }),
      }),
    ).toEqual({ status: "error", message: DEBTS_ERROR_FALLBACK });
  });
});

describe("debtsFailureView", () => {
  it("keeps the list visible when rows already exist", () => {
    expect(debtsFailureView(envelope({ requiredPlan: "plus" }), true)).toEqual({
      status: "ready",
    });
    expect(debtsFailureView(new Error("boom"), true)).toEqual({
      status: "ready",
    });
  });

  it("classifies the failure when the list is empty", () => {
    expect(debtsFailureView(envelope({ requiredPlan: "plus" }), false)).toEqual({
      status: "plan-limit",
      requiredPlan: "plus",
    });
    expect(debtsFailureView("خطای ناشناخته رخ داد.", false)).toEqual({
      status: "error",
      message: "خطای ناشناخته رخ داد.",
    });
  });
});

describe("initialDebtsView", () => {
  it("shows existing rows immediately instead of a loading state", () => {
    expect(initialDebtsView(true)).toEqual({ status: "ready" });
    expect(initialDebtsView(false)).toEqual({ status: "loading" });
  });
});

describe("debtsErrorMessage", () => {
  it("returns the Persian fallback for a missing error", () => {
    expect(debtsErrorMessage(undefined)).toBe(DEBTS_ERROR_FALLBACK);
  });

  it("keeps a Persian rejection string (handleError's no-response case)", () => {
    expect(debtsErrorMessage("خطای ناشناخته رخ داد.")).toBe(
      "خطای ناشناخته رخ داد.",
    );
  });
});
