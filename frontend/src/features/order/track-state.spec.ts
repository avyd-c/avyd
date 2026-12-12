import { describe, expect, it } from "vitest";
import { classifyTrackError, trackLoadState } from "./track-state";

/**
 * The tracking page's error decision: the same failure used to render as
 * "order not found" whatever happened, so a network drop or a 500 lied to the
 * visitor. These pin the four outcomes: success, 404, a transport failure and
 * a server failure. Pure, no DOM — see `CONVENTIONS-frontend.md`.
 */

describe("classifyTrackError", () => {
  it("reads a 404 as a missing order", () => {
    // A thunk rejects with the envelope itself.
    expect(
      classifyTrackError({ statusCode: 404, message: "order.not_found" })
    ).toBe("not-found");
    // A wrapped axios error carries the status one level down.
    expect(classifyTrackError({ response: { status: 404 } })).toBe("not-found");
  });

  it("reads a transport failure as a connection problem", () => {
    // No response at all: offline, DNS, CORS.
    expect(classifyTrackError(new Error("Network Error"))).toBe("connection");
    // `rejectPublic` falls back to this Persian string when there is no body.
    expect(classifyTrackError("خطای ناشناخته رخ داد.")).toBe("connection");
    // A timeout is the same story on the wire.
    expect(classifyTrackError({ response: { status: 408 } })).toBe("connection");
    expect(classifyTrackError(null)).toBe("connection");
  });

  it("reads a server failure as temporary", () => {
    expect(classifyTrackError({ statusCode: 500 })).toBe("temporary");
    expect(classifyTrackError({ statusCode: 503 })).toBe("temporary");
    expect(classifyTrackError({ response: { status: 502 } })).toBe("temporary");
    // Throttling is temporary too: waiting and retrying is the answer.
    expect(classifyTrackError({ statusCode: 429 })).toBe("temporary");
  });

  it("treats any other refusal as an unusable link", () => {
    expect(classifyTrackError({ statusCode: 400 })).toBe("not-found");
    expect(classifyTrackError({ statusCode: 401 })).toBe("not-found");
    expect(classifyTrackError({ statusCode: 403 })).toBe("not-found");
  });
});

describe("trackLoadState", () => {
  it("is ready when the order resolved", () => {
    expect(trackLoadState({ ok: true })).toBe("ready");
  });

  it("hands back the failure kind for a rejection", () => {
    expect(
      trackLoadState({ ok: false, error: { statusCode: 404 } })
    ).toBe("not-found");
    expect(
      trackLoadState({ ok: false, error: new Error("Network Error") })
    ).toBe("connection");
    expect(
      trackLoadState({ ok: false, error: { statusCode: 500 } })
    ).toBe("temporary");
  });
});
