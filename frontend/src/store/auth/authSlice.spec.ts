import { describe, expect, it } from "vitest";
import reducer from "./authSlice";
import { logoutAPI } from "./action";

describe("authSlice logout", () => {
  it("clears the session even when the logout request fails", () => {
    const signedIn = { isAuthenticated: true, pending: false, error: null };

    const next = reducer(
      signedIn,
      logoutAPI.rejected(new Error("network"), "logout-request")
    );

    expect(next.isAuthenticated).toBe(false);
    expect(next.pending).toBe(false);
  });
});
