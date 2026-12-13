import { describe, it, expect } from "vitest";
import {
  LOAD_ERROR_FALLBACK,
  PERMISSION_DENIED_FALLBACK,
  STALE_NOTICE,
  classifyLoad,
  isPermissionDenied,
  loadErrorMessage,
  permissionDeniedMessage,
} from "./load-state";

const envelope = (overrides: Record<string, unknown> = {}) => ({
  statusCode: 500,
  success: false,
  message: "خطای سرور رخ داد.",
  data: null,
  ...overrides,
});

describe("classifyLoad", () => {
  it("is ready when rows are on screen and no request failed", () => {
    expect(classifyLoad({ pending: false, error: null, count: 3 })).toBe("ready");
  });

  it("keeps rows on a failed refresh and reports them as stale", () => {
    expect(
      classifyLoad({ pending: false, error: envelope(), count: 3 })
    ).toBe("stale");
    expect(
      classifyLoad({ pending: false, error: { message: "Rejected" }, count: 1 })
    ).toBe("stale");
  });

  it("is loading while the first request is in flight", () => {
    expect(classifyLoad({ pending: true, error: null, count: 0 })).toBe("loading");
  });

  it("prefers loading over a leftover error while a retry is in flight", () => {
    expect(
      classifyLoad({ pending: true, error: envelope(), count: 0 })
    ).toBe("loading");
  });

  it("is error, never empty, when a request failed and nothing is on screen", () => {
    expect(classifyLoad({ pending: false, error: envelope(), count: 0 })).toBe(
      "error"
    );
  });

  it("is empty only for a settled, successful response with no rows", () => {
    expect(classifyLoad({ pending: false, error: null, count: 0 })).toBe("empty");
  });
});

describe("loadErrorMessage", () => {
  it("keeps a Persian server message", () => {
    expect(loadErrorMessage(envelope({ message: "دسترسی ندارید." }))).toBe(
      "دسترسی ندارید."
    );
  });

  it("reads a message from an axios-wrapped envelope too", () => {
    expect(
      loadErrorMessage({ response: { data: envelope({ message: "خطای شبکه." }) } })
    ).toBe("خطای شبکه.");
  });

  it("never renders the raw thunk status word", () => {
    expect(loadErrorMessage({ name: "Error", message: "Rejected" })).toBe(
      LOAD_ERROR_FALLBACK
    );
  });

  it("never renders an English transport message", () => {
    expect(loadErrorMessage(new Error("Network Error"))).toBe(
      LOAD_ERROR_FALLBACK
    );
  });

  it("keeps a Persian rejection string (handleError's no-response case)", () => {
    expect(loadErrorMessage("خطای ناشناخته رخ داد.")).toBe(
      "خطای ناشناخته رخ داد."
    );
  });

  it("uses the caller's fallback for a missing error", () => {
    expect(loadErrorMessage(undefined, "دریافت منوها انجام نشد")).toBe(
      "دریافت منوها انجام نشد"
    );
  });

  it("exposes the shared stale copy", () => {
    expect(STALE_NOTICE).toMatch(/اطلاعات قبلی/);
  });
});

describe("isPermissionDenied", () => {
  it("recognises a 403 envelope rejected by a thunk", () => {
    expect(
      isPermissionDenied(envelope({ statusCode: 403, message: "دسترسی ندارید." })),
    ).toBe(true);
  });

  it("recognises an axios-wrapped 403", () => {
    expect(
      isPermissionDenied({
        response: { status: 403, data: envelope({ statusCode: 403 }) },
      }),
    ).toBe(true);
  });

  it("does not treat a plan-ceiling 403 as a permission problem", () => {
    expect(
      isPermissionDenied(
        envelope({ statusCode: 403, requiredPlan: "pro" }),
      ),
    ).toBe(false);
  });

  it("ignores other statuses and empty errors", () => {
    expect(isPermissionDenied(envelope({ statusCode: 500 }))).toBe(false);
    expect(isPermissionDenied(envelope({ statusCode: 401 }))).toBe(false);
    expect(isPermissionDenied({ message: "Rejected" })).toBe(false);
    expect(isPermissionDenied(undefined)).toBe(false);
    expect(isPermissionDenied(null)).toBe(false);
  });
});

describe("permissionDeniedMessage", () => {
  it("keeps the server's Persian message", () => {
    expect(
      permissionDeniedMessage(
        envelope({
          statusCode: 403,
          message: "شما مجوز لازم برای انجام این عملیات را ندارید.",
        }),
      ),
    ).toBe("شما مجوز لازم برای انجام این عملیات را ندارید.");
  });

  it("falls back to Persian when the message is not displayable", () => {
    expect(
      permissionDeniedMessage({ name: "Error", message: "Forbidden" }),
    ).toBe(PERMISSION_DENIED_FALLBACK);
  });
});
