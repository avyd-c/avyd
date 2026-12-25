import { describe, expect, it } from "vitest";
import {
  FAILED_MESSAGE,
  INVALID_LINK_MESSAGE,
  UNCONFIRMED_MESSAGE,
  callbackView,
  formatCallbackDate,
  formatRefId,
  normalizeCallbackSuccess,
  normalizeStatus,
  normalizeTrackId,
  parseCallbackParams,
  type CallbackInput,
} from "./payment-callback";

/**
 * Pure-helper coverage for the payment callback state machine — no DOM, no
 * store (see CONVENTIONS-frontend). The point is the state matrix: a direct
 * visit, a gateway `success=0`, a verified payment, a rejected verify and an
 * invalid date must each land on a distinct, renderable view.
 */

const TRACK_ID = "15966442233311";
const ISO_DATE = "2026-12-12T10:00:00.000Z";

const input = (overrides: Partial<CallbackInput> = {}): CallbackInput => ({
  trackId: TRACK_ID,
  success: null,
  status: null,
  pending: false,
  attempted: true,
  paramsReady: true,
  verifyResult: null,
  error: null,
  ...overrides,
});

describe("parseCallbackParams", () => {
  it("reads and trims the four gateway parameters", () => {
    expect(
      parseCallbackParams(
        "?trackId=15966442233311&success=1&status=2&orderId=42"
      )
    ).toEqual({
      trackId: "15966442233311",
      success: "1",
      status: "2",
      orderId: "42",
    });
    expect(
      parseCallbackParams(`?trackId=%20${TRACK_ID}%20&success=%200%20&status=%202%20&orderId=%2042%20`)
    ).toEqual({
      trackId: TRACK_ID,
      success: "0",
      status: "2",
      orderId: "42",
    });
  });

  it("returns nulls for an empty query string", () => {
    expect(parseCallbackParams("")).toEqual({
      trackId: null,
      success: null,
      status: null,
      orderId: null,
    });
    expect(parseCallbackParams("?foo=bar")).toEqual({
      trackId: null,
      success: null,
      status: null,
      orderId: null,
    });
  });

  it("rejects an empty, over-long or non-numeric trackId", () => {
    expect(parseCallbackParams("?trackId=%20%20").trackId).toBeNull();
    expect(parseCallbackParams(`?trackId=${"1".repeat(33)}`).trackId).toBeNull();
    expect(parseCallbackParams("?trackId=has%20space").trackId).toBeNull();
    expect(parseCallbackParams("?trackId=AUTH-1").trackId).toBeNull();
    expect(parseCallbackParams("?trackId=%D8%A2").trackId).toBeNull();
  });

  it("bounds orderId to 128 chars and blank parameters to null", () => {
    expect(parseCallbackParams(`?orderId=${"4".repeat(128)}`).orderId).toBe(
      "4".repeat(128)
    );
    expect(parseCallbackParams(`?orderId=${"4".repeat(129)}`).orderId).toBeNull();
    expect(parseCallbackParams("?orderId=%20%20").orderId).toBeNull();
    expect(parseCallbackParams("?status=%20%20").status).toBeNull();
    expect(parseCallbackParams("?status=2").status).toBe("2");
  });

  it("forwards only a short signed-integer status, like the backend DTO", () => {
    expect(normalizeStatus("2")).toBe("2");
    expect(normalizeStatus(" -1 ")).toBe("-1");
    expect(normalizeStatus("12345678")).toBe("12345678");
    expect(normalizeStatus("123456789")).toBeNull();
    expect(normalizeStatus("abc")).toBeNull();
    expect(normalizeStatus("2.5")).toBeNull();
    expect(normalizeStatus("")).toBeNull();
    expect(normalizeStatus(null)).toBeNull();
    // A mangled status is dropped, never forwarded into a strict-pipe 400.
    expect(parseCallbackParams(`?trackId=${TRACK_ID}&status=abc`).status).toBeNull();
    expect(parseCallbackParams(`?trackId=${TRACK_ID}&status=${"9".repeat(20)}`).status).toBeNull();
  });

  it("only recognises 1 / 0 as success", () => {
    expect(normalizeCallbackSuccess("1")).toBe("1");
    expect(normalizeCallbackSuccess(" 1 ")).toBe("1");
    expect(normalizeCallbackSuccess("0")).toBe("0");
    expect(normalizeCallbackSuccess(" 0 ")).toBe("0");
    expect(normalizeCallbackSuccess("yes")).toBeNull();
    expect(normalizeCallbackSuccess("FAILED")).toBeNull();
    expect(normalizeCallbackSuccess("")).toBeNull();
    expect(normalizeCallbackSuccess(null)).toBeNull();
    expect(parseCallbackParams("?success=whatever").success).toBeNull();
  });

  it("keeps a numeric trackId and trims it", () => {
    expect(normalizeTrackId(` ${TRACK_ID} `)).toBe(TRACK_ID);
    expect(normalizeTrackId("15966442233311")).toBe("15966442233311");
    expect(normalizeTrackId("")).toBeNull();
    expect(normalizeTrackId("   ")).toBeNull();
    expect(normalizeTrackId(undefined)).toBeNull();
    expect(normalizeTrackId("12a3")).toBeNull();
    expect(normalizeTrackId("1".repeat(32))).toBe("1".repeat(32));
    expect(normalizeTrackId("1".repeat(33))).toBeNull();
  });
});

describe("callbackView", () => {
  it("is pending until the query string has been read", () => {
    expect(callbackView(input({ paramsReady: false }))).toEqual({
      kind: "pending",
    });
  });

  it("is invalid on a direct visit without parameters — never an empty card", () => {
    const view = callbackView(
      input({ trackId: null, success: null, status: null, attempted: false })
    );
    expect(view.kind).toBe("invalid");
    if (view.kind === "invalid") {
      expect(view.message).toBe(INVALID_LINK_MESSAGE);
      expect(view.message.length).toBeGreaterThan(0);
    }
  });

  it("is invalid for a trackId that is present but unusable", () => {
    expect(
      callbackView(input({ trackId: "has space", attempted: false })).kind
    ).toBe("invalid");
    expect(
      callbackView(input({ trackId: "ABC-1", success: "1", attempted: false }))
        .kind
    ).toBe("invalid");
  });

  it("shows the gateway failure for success=0", () => {
    const view = callbackView(input({ success: "0" }));
    expect(view.kind).toBe("failed");
    if (view.kind === "failed") {
      expect(view.message).toBe(FAILED_MESSAGE);
      expect(view.canRetry).toBe(false);
    }
  });

  it("still shows the failure for success=0 without a trackId", () => {
    const view = callbackView(
      input({ trackId: null, success: "0", attempted: false })
    );
    expect(view.kind).toBe("failed");
    if (view.kind === "failed") {
      expect(view.message).toBe(FAILED_MESSAGE);
      expect(view.canRetry).toBe(false);
    }
  });

  it("does not treat the raw status as failure — success drives the view", () => {
    // A numeric gateway status with no explicit success=0 is not a failure.
    expect(callbackView(input({ status: "2", attempted: false }))).toEqual({
      kind: "pending",
    });
  });

  it("is pending while verify is in flight", () => {
    expect(callbackView(input({ pending: true }))).toEqual({
      kind: "pending",
    });
  });

  it("is pending on the first render with a trackId, before the dispatch", () => {
    expect(callbackView(input({ attempted: false }))).toEqual({
      kind: "pending",
    });
  });

  it("renders a verified payment", () => {
    const view = callbackView(
      input({ verifyResult: { refId: 123456, endDate: ISO_DATE } })
    );
    expect(view.kind).toBe("success");
    if (view.kind === "success") {
      expect(view.refId).toBe("123456");
      expect(view.endDateLabel).not.toBeNull();
    }
  });

  it("never prints an invalid end date", () => {
    const view = callbackView(
      input({ verifyResult: { refId: 1, endDate: "not-a-date" } })
    );
    expect(view.kind).toBe("success");
    if (view.kind === "success") {
      expect(view.endDateLabel).toBeNull();
    }
  });

  it("omits an empty refId instead of printing a blank code", () => {
    const view = callbackView(
      input({ verifyResult: { refId: "", endDate: ISO_DATE } })
    );
    if (view.kind === "success") expect(view.refId).toBeNull();
  });

  it("shows the server message when verify rejects, with a retry", () => {
    const view = callbackView(
      input({ error: "پرداخت ناموفق بود.", attempted: true })
    );
    expect(view.kind).toBe("failed");
    if (view.kind === "failed") {
      expect(view.message).toBe("پرداخت ناموفق بود.");
      expect(view.canRetry).toBe(true);
    }
  });

  it("does not get stuck when verify settles without a result or an error", () => {
    const view = callbackView(input({ attempted: true }));
    expect(view.kind).toBe("failed");
    if (view.kind === "failed") {
      expect(view.message).toBe(UNCONFIRMED_MESSAGE);
      expect(view.canRetry).toBe(true);
    }
  });

  it("lets a verify result win over a success=0", () => {
    const view = callbackView(
      input({
        success: "0",
        verifyResult: { refId: 7, endDate: ISO_DATE },
      })
    );
    expect(view.kind).toBe("success");
  });
});

describe("formatCallbackDate", () => {
  it("returns null for a missing or unparseable date", () => {
    expect(formatCallbackDate(null)).toBeNull();
    expect(formatCallbackDate(undefined)).toBeNull();
    expect(formatCallbackDate("")).toBeNull();
    expect(formatCallbackDate("not-a-date")).toBeNull();
    expect(formatCallbackDate("2026-99-99")).toBeNull();
  });

  it("formats a valid ISO date in Persian", () => {
    const label = formatCallbackDate(ISO_DATE);
    expect(label).not.toBeNull();
    expect(label).not.toMatch(/NaN|Invalid/);
    expect(label).toMatch(/[۰-۹]/);
  });
});

describe("formatRefId", () => {
  it("keeps a real code and drops an empty one", () => {
    expect(formatRefId(0)).toBe("0");
    expect(formatRefId(123)).toBe("123");
    expect(formatRefId("")).toBeNull();
    expect(formatRefId("   ")).toBeNull();
    expect(formatRefId(null)).toBeNull();
  });
});
