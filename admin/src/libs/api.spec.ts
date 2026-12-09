import { describe, expect, it } from "vitest";
import { getErrorMessage, getHttpStatus, unwrap, type ApiEnvelope } from "./api";

describe("unwrap", () => {
  it("returns the data field of the envelope", () => {
    const envelope: ApiEnvelope<{ id: string }> = {
      success: true,
      data: { id: "1" },
      message: "ok",
      statusCode: 200,
    };
    expect(unwrap(envelope)).toEqual({ id: "1" });
  });

  it("passes through null data", () => {
    const envelope: ApiEnvelope<null> = {
      success: true,
      data: null,
      message: "ok",
      statusCode: 200,
    };
    expect(unwrap(envelope)).toBeNull();
  });
});

describe("getErrorMessage", () => {
  it("prefers the backend message", () => {
    const err = { response: { data: { message: "دسترسی ندارید" } } };
    expect(getErrorMessage(err)).toBe("دسترسی ندارید");
  });

  it("falls back to the axios message", () => {
    const err = { message: "Network Error" };
    expect(getErrorMessage(err)).toBe("Network Error");
  });

  it("falls back to the generic Persian message", () => {
    expect(getErrorMessage(null)).toBe("خطای ناشناخته");
  });
});

describe("getHttpStatus", () => {
  it("returns the response status when present", () => {
    expect(getHttpStatus({ response: { status: 404 } })).toBe(404);
  });

  it("returns undefined without a response", () => {
    expect(getHttpStatus({ message: "boom" })).toBeUndefined();
    expect(getHttpStatus(null)).toBeUndefined();
  });
});
