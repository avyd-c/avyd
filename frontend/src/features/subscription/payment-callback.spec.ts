import { describe, expect, it } from "vitest";
import {
  FAILED_MESSAGE,
  INVALID_LINK_MESSAGE,
  UNCONFIRMED_MESSAGE,
  callbackView,
  formatCallbackDate,
  formatRefId,
  normalizeAuthority,
  normalizeCallbackStatus,
  parseCallbackParams,
  type CallbackInput,
} from "./payment-callback";

/**
 * Pure-helper coverage for the payment callback state machine — no DOM, no
 * store (see CONVENTIONS-frontend). The point is the state matrix: a direct
 * visit, a gateway NOK, a verified payment, a rejected verify and an invalid
 * date must each land on a distinct, renderable view.
 */

const AUTHORITY = "A000000000000000000000000000000001";
const ISO_DATE = "2026-12-12T10:00:00.000Z";

const input = (overrides: Partial<CallbackInput> = {}): CallbackInput => ({
  authority: AUTHORITY,
  status: null,
  pending: false,
  attempted: true,
  paramsReady: true,
  verifyResult: null,
  error: null,
  ...overrides,
});

describe("parseCallbackParams", () => {
  it("reads and trims the two gateway parameters", () => {
    expect(
      parseCallbackParams(`?Authority=%20${AUTHORITY}%20&Status=nok`)
    ).toEqual({ authority: AUTHORITY, status: "NOK" });
    expect(parseCallbackParams("?Authority=AUTH-1&Status=OK")).toEqual({
      authority: "AUTH-1",
      status: "OK",
    });
  });

  it("returns nulls for an empty query string", () => {
    expect(parseCallbackParams("")).toEqual({ authority: null, status: null });
    expect(parseCallbackParams("?foo=bar")).toEqual({
      authority: null,
      status: null,
    });
  });

  it("rejects an empty, over-long or non-token Authority", () => {
    expect(parseCallbackParams("?Authority=%20%20").authority).toBeNull();
    expect(parseCallbackParams(`?Authority=${"A".repeat(129)}`).authority).toBeNull();
    expect(parseCallbackParams("?Authority=has%20space").authority).toBeNull();
    expect(parseCallbackParams("?Authority=%D8%A2").authority).toBeNull();
  });

  it("only recognises OK / NOK as Status", () => {
    expect(normalizeCallbackStatus("ok")).toBe("OK");
    expect(normalizeCallbackStatus(" NOK ")).toBe("NOK");
    expect(normalizeCallbackStatus("FAILED")).toBeNull();
    expect(normalizeCallbackStatus(null)).toBeNull();
    expect(parseCallbackParams("?Status=whatever").status).toBeNull();
  });

  it("keeps a URL-safe authority", () => {
    expect(normalizeAuthority(" AUTH-1 ")).toBe("AUTH-1");
    expect(normalizeAuthority("")).toBeNull();
    expect(normalizeAuthority(undefined)).toBeNull();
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
      input({ authority: null, status: null, attempted: false })
    );
    expect(view.kind).toBe("invalid");
    if (view.kind === "invalid") {
      expect(view.message).toBe(INVALID_LINK_MESSAGE);
      expect(view.message.length).toBeGreaterThan(0);
    }
  });

  it("is invalid for an authority that is present but unusable", () => {
    expect(
      callbackView(input({ authority: "has space", attempted: false })).kind
    ).toBe("invalid");
  });

  it("shows the gateway failure for Status=NOK", () => {
    const view = callbackView(input({ status: "NOK" }));
    expect(view.kind).toBe("failed");
    if (view.kind === "failed") {
      expect(view.message).toBe(FAILED_MESSAGE);
      expect(view.canRetry).toBe(false);
    }
  });

  it("still shows the failure for Status=NOK without an authority", () => {
    const view = callbackView(
      input({ authority: null, status: "NOK", attempted: false })
    );
    expect(view.kind).toBe("failed");
  });

  it("is pending while verify is in flight", () => {
    expect(callbackView(input({ pending: true }))).toEqual({
      kind: "pending",
    });
  });

  it("is pending on the first render with an authority, before the dispatch", () => {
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

  it("lets a verify result win over a NOK status", () => {
    const view = callbackView(
      input({
        status: "NOK",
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
