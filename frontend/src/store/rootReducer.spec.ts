import { type UnknownAction } from "@reduxjs/toolkit";
import { describe, expect, it } from "vitest";
import { login, logoutAPI } from "./auth/action";
import { handleError } from "./handleError";
import { logout } from "./auth/authSlice";
import { setSidebarSmall } from "./ui/uiSlice";
import {
  resetAll,
  rootReducer,
  sessionReducer,
  type RootReducerState,
} from "./rootReducer";

const initial = rootReducer(undefined, { type: "@@INIT" });

/** Simulate a signed-in account with data in every slice. */
function dirtyState(): RootReducerState {
  return Object.fromEntries(
    Object.keys(initial).map((key) => [
      key,
      key === "ui" ? { isSidebarFull: false } : { stale: `owner-a-${key}` },
    ])
  ) as unknown as RootReducerState;
}

const sessionEndActions = [
  ["resetAll", () => resetAll()],
  ["logout (401 / guard failure)", () => logout()],
  ["logoutAPI pending", () => logoutAPI.pending("req", undefined)],
  [
    "logoutAPI fulfilled",
    () => logoutAPI.fulfilled(undefined, "req", undefined),
  ],
  [
    "logoutAPI rejected",
    () => logoutAPI.rejected(new Error("offline"), "req", undefined),
  ],
] as const;

describe("session reset", () => {
  it.each(sessionEndActions)(
    "%s resets every domain slice and keeps the ui preference",
    (_name, makeAction) => {
      const next = sessionReducer(dirtyState(), makeAction());

      for (const key of Object.keys(initial)) {
        if (key === "ui") continue;
        expect(next[key as keyof RootReducerState]).toEqual(
          initial[key as keyof RootReducerState]
        );
      }
      expect(next.ui).toEqual({ isSidebarFull: false });
    }
  );

  it("hides account A's data when B logs in on the same tab", () => {
    const credentials = { phonenumber: "1000", password: "secret" };
    const ownerA = {
      _id: "a",
      name: "Owner A",
      phonenumber: "1000",
      role: "user" as const,
    };
    const ownerB = {
      _id: "b",
      name: "Owner B",
      phonenumber: "2000",
      role: "user" as const,
    };

    let state = sessionReducer(
      undefined,
      login.fulfilled({ data: { user: ownerA } }, "req-a", credentials)
    );
    expect(state.user.user?.name).toBe("Owner A");

    state = sessionReducer(state, logout());
    expect(state.user.user).toBeNull();
    expect(state.auth.isAuthenticated).toBe(false);

    state = sessionReducer(
      state,
      login.fulfilled({ data: { user: ownerB } }, "req-b", credentials)
    );
    expect(state.user.user?.name).toBe("Owner B");
    expect(JSON.stringify(state)).not.toContain("Owner A");
  });

  it("clears pending and error flags left by in-flight requests", () => {
    const credentials = { phonenumber: "1000", password: "secret" };
    let state = sessionReducer(undefined, login.pending("req", credentials));
    expect(state.auth.pending).toBe(true);
    expect(state.user.pending).toBe(true);

    state = sessionReducer(state, logout());
    expect(state.auth.pending).toBe(false);
    expect(state.auth.error).toBeNull();
    expect(state.user.pending).toBe(false);
    expect(state.user.error).toBeNull();
  });

  it("resets domain state for a 401 routed through handleError", () => {
    const dispatched: UnknownAction[] = [];
    const thunkAPI = {
      dispatch: (action: UnknownAction) => dispatched.push(action),
      rejectWithValue: (value: unknown) => value,
    } as unknown as Parameters<typeof handleError>[1];

    handleError({ response: { status: 401, data: "unauthorized" } }, thunkAPI);
    expect(dispatched.map((action) => action.type)).toContain(logout.type);

    let state = dirtyState();
    for (const action of dispatched) state = sessionReducer(state, action);
    expect(state.user).toEqual(initial.user);
    expect(state.order).toEqual(initial.order);
    expect(state.menu).toEqual(initial.menu);
  });

  it("leaves state alone for actions that are not session-ending", () => {
    const dirty = dirtyState();
    const next = sessionReducer(dirty, setSidebarSmall(true));

    expect(next.user).toEqual(dirty.user);
    expect(next.ui).toEqual({ isSidebarFull: true });
  });
});
