import { describe, expect, it } from "vitest";
import { authPersistTransform } from "./authPersistTransform";
import type { AuthState } from "./authSlice";

const midLogin: AuthState = {
  isAuthenticated: true,
  pending: true,
  error: { name: "Error", message: "network" },
};

describe("authPersistTransform", () => {
  it("persists only isAuthenticated, never pending or error", () => {
    const stored = authPersistTransform.in(midLogin, "auth", {});

    expect(stored).toEqual({ isAuthenticated: true });
    expect(stored).not.toHaveProperty("pending");
    expect(stored).not.toHaveProperty("error");
  });

  it("restores only isAuthenticated and clears a stored pending flag and error", () => {
    const stored = {
      isAuthenticated: true,
      pending: true,
      error: { message: "stale" },
    } as Partial<AuthState>;

    const rehydrated = authPersistTransform.out(stored, "auth", {});

    expect(rehydrated).toEqual({
      isAuthenticated: true,
      pending: false,
      error: null,
    });
  });

  it("defaults to signed out when nothing was persisted", () => {
    const rehydrated = authPersistTransform.out({}, "auth", {});

    expect(rehydrated).toEqual({
      isAuthenticated: false,
      pending: false,
      error: null,
    });
  });
});
