import { describe, expect, it, vi } from "vitest";
import { handleError } from "./handleError";
import { logout } from "./auth/authSlice";
import { setUser } from "./user/userSlice";

function thunkApi() {
  return {
    dispatch: vi.fn(),
    rejectWithValue: (value: unknown) => value,
  } as unknown as Parameters<typeof handleError>[1] & {
    dispatch: ReturnType<typeof vi.fn>;
  };
}

describe("handleError session classification", () => {
  it("does not end the session for a transient response", () => {
    const api = thunkApi();
    handleError({ response: { status: 500, data: { message: "busy" } } }, api);
    handleError({ response: { status: 429 } }, api);

    expect(api.dispatch).not.toHaveBeenCalled();
  });

  it("does not end the session for a network failure", () => {
    const api = thunkApi();
    handleError({}, api);

    expect(api.dispatch).not.toHaveBeenCalled();
  });

  it("still ends the session on 401", () => {
    const api = thunkApi();
    handleError({ response: { status: 401, data: "unauthorized" } }, api);

    expect(api.dispatch.mock.calls.map(([action]) => action)).toEqual([
      logout(),
      setUser(null),
    ]);
  });
});
