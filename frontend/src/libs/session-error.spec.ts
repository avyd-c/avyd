import { describe, expect, it } from "vitest";
import { isSessionDeadError } from "./session-error";

function axiosFailure(status: number) {
  return {
    response: { status, data: { statusCode: status, message: "error" } },
  };
}

describe("isSessionDeadError", () => {
  it("treats only 401 as a dead session", () => {
    expect(isSessionDeadError(axiosFailure(401))).toBe(true);
    for (const status of [500, 502, 504, 429]) {
      expect(isSessionDeadError(axiosFailure(status))).toBe(false);
    }
  });

  it("treats network and timeout failures as retryable", () => {
    expect(isSessionDeadError(new Error("Network Error"))).toBe(false);
    expect(isSessionDeadError({})).toBe(false);
    expect(isSessionDeadError(null)).toBe(false);
    expect(isSessionDeadError("خطای ناشناخته رخ داد.")).toBe(false);
  });

  it("reads statusCode from thunk rejection payloads", () => {
    expect(isSessionDeadError({ statusCode: 401, message: "unauthorized" })).toBe(
      true,
    );
    expect(isSessionDeadError({ statusCode: 429, message: "busy" })).toBe(false);
    expect(isSessionDeadError({ statusCode: 502, message: "bad gateway" })).toBe(
      false,
    );
  });

  it("does not infer a status from a string statusCode", () => {
    expect(isSessionDeadError({ statusCode: "401" })).toBe(false);
  });
});
