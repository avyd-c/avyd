import { afterEach, describe, expect, it, vi } from "vitest";
import {
  isPushPermissionBlocked,
  isSubscriptionGoneError,
  permissionToUiState,
  readPushPermission,
  shouldSyncPush,
} from "./status";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("permissionToUiState", () => {
  it("shows off for a denied permission, even with a stored subscription", () => {
    expect(permissionToUiState("denied", true)).toBe("off");
  });

  it("shows off until permission is granted", () => {
    expect(permissionToUiState("default", true)).toBe("off");
  });

  it("shows on only when granted and subscribed", () => {
    expect(permissionToUiState("granted", false)).toBe("off");
    expect(permissionToUiState("granted", true)).toBe("on");
  });

  it("keeps unsupported distinct from off", () => {
    expect(permissionToUiState("unsupported", true)).toBe("unsupported");
  });
});

describe("isPushPermissionBlocked", () => {
  it("is blocked only on denied", () => {
    expect(isPushPermissionBlocked("denied")).toBe(true);
    for (const permission of ["default", "granted", "unsupported"] as const) {
      expect(isPushPermissionBlocked(permission)).toBe(false);
    }
  });
});

describe("shouldSyncPush", () => {
  const base = {
    vapidKey: "BPk-public",
    intent: "enabled",
    permission: "granted",
    hasSubscriptionId: false,
  } as const;

  it("syncs when a key exists, the owner has not disabled push and permission is granted", () => {
    expect(shouldSyncPush({ ...base })).toBe(true);
  });

  it("never syncs without a configured key", () => {
    expect(shouldSyncPush({ ...base, vapidKey: "" })).toBe(false);
    expect(shouldSyncPush({ ...base, vapidKey: "   " })).toBe(false);
  });

  it("never re-subscribes a device the owner disabled", () => {
    expect(shouldSyncPush({ ...base, intent: "disabled" })).toBe(false);
  });

  it("never touches the browser before permission is granted", () => {
    expect(shouldSyncPush({ ...base, permission: "default" })).toBe(false);
    expect(shouldSyncPush({ ...base, permission: "denied" })).toBe(false);
    expect(shouldSyncPush({ ...base, permission: "unsupported" })).toBe(false);
  });

  it("skips the upsert when the server id is already known", () => {
    expect(shouldSyncPush({ ...base, hasSubscriptionId: true })).toBe(false);
  });
});

describe("isSubscriptionGoneError", () => {
  it("recognises the server's 404 envelope", () => {
    expect(
      isSubscriptionGoneError({
        statusCode: 404,
        success: false,
        message: "اشتراک پیدا نشد",
        data: null,
      })
    ).toBe(true);
  });

  it("ignores every other failure shape", () => {
    expect(isSubscriptionGoneError({ statusCode: 500 })).toBe(false);
    expect(isSubscriptionGoneError({ statusCode: "404" })).toBe(false);
    expect(isSubscriptionGoneError("خطای ناشناخته")).toBe(false);
    expect(isSubscriptionGoneError(new Error("network"))).toBe(false);
    expect(isSubscriptionGoneError(undefined)).toBe(false);
  });
});

describe("readPushPermission", () => {
  it("is unsupported when the Notification API is absent", () => {
    vi.stubGlobal("window", {});
    expect(readPushPermission()).toBe("unsupported");
  });

  it("is unsupported without a window (server render)", () => {
    expect(readPushPermission()).toBe("unsupported");
  });

  it("maps the browser's permission verbatim", () => {
    for (const permission of ["default", "granted", "denied"] as const) {
      vi.stubGlobal("window", { Notification: { permission } });
      expect(readPushPermission()).toBe(permission);
    }
  });
});
