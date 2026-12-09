import { describe, it, expect } from "vitest";
import { toSubscribeBody } from "./subscribe-body";

describe("toSubscribeBody", () => {
  it("flattens a valid PushSubscription", () => {
    const sub = {
      endpoint: "https://fcm.example.com/abc",
      toJSON: () => ({
        keys: { p256dh: "p256dh-value", auth: "auth-value" },
      }),
    };

    const result = toSubscribeBody(sub, "test-agent");
    expect(result).toEqual({
      endpoint: "https://fcm.example.com/abc",
      p256dh: "p256dh-value",
      auth: "auth-value",
      userAgent: "test-agent",
    });
  });

  it("returns null when keys are missing", () => {
    const sub = {
      endpoint: "https://fcm.example.com/abc",
      toJSON: () => ({ keys: { p256dh: "p256dh-value" } }),
    };

    expect(toSubscribeBody(sub)).toBeNull();
  });

  it("returns null when keys are completely missing", () => {
    const sub = {
      endpoint: "https://fcm.example.com/abc",
      toJSON: () => ({ keys: {} }),
    };

    expect(toSubscribeBody(sub)).toBeNull();
  });

  it("works without userAgent", () => {
    const sub = {
      endpoint: "https://fcm.example.com/abc",
      toJSON: () => ({ keys: { p256dh: "p256dh-value", auth: "auth-value" } }),
    };

    const result = toSubscribeBody(sub);
    expect(result?.userAgent).toBeUndefined();
  });
});