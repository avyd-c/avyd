import { describe, expect, it } from "vitest";
import reducer, { clearPushError, type PushSliceState } from "./pushSlice";
import { getVapidKey, subscribePush, unsubscribePush } from "./action";
import type { SubscribePushBody } from "./action";

const body: SubscribePushBody = {
  endpoint: "https://push.example.com/abc",
  p256dh: "p256dh-value",
  auth: "auth-value",
  userAgent: "TestBrowser/1.0",
};

const subscription = {
  id: "sub-1",
  endpoint: body.endpoint,
  createdAt: "2026-12-01T10:00:00.000Z",
};

/** A slice already holding a server subscription. */
function subscribedState(): PushSliceState {
  return reducer(
    undefined,
    subscribePush.fulfilled(
      { data: subscription, message: "اشتراک ثبت شد" },
      "req-s",
      body
    )
  );
}

describe("push subscription state", () => {
  it("stores the server subscription after a successful subscribe", () => {
    const state = subscribedState();

    expect(state.subscribed).toBe(true);
    expect(state.subscriptionId).toBe("sub-1");
    expect(state.endpoint).toBe(body.endpoint);
    expect(state.userAgent).toBe(body.userAgent);
    expect(state.subscribedAt).toBe(subscription.createdAt);
    expect(state.subscribePending).toBe(false);
    expect(state.error).toBeNull();
  });

  it("marks unsubscribe pending while keeping the subscription until the server confirms", () => {
    const pending = reducer(
      subscribedState(),
      unsubscribePush.pending("req-u", { id: "sub-1" })
    );

    expect(pending.unsubscribePending).toBe(true);
    expect(pending.subscribed).toBe(true);
    expect(pending.subscriptionId).toBe("sub-1");
    expect(pending.error).toBeNull();
  });

  it("clears the subscription only after a successful unsubscribe", () => {
    const next = reducer(
      subscribedState(),
      unsubscribePush.fulfilled({ success: true }, "req-u", { id: "sub-1" })
    );

    expect(next.subscribed).toBe(false);
    expect(next.subscriptionId).toBeNull();
    expect(next.endpoint).toBeNull();
    expect(next.subscribedAt).toBeNull();
    expect(next.unsubscribePending).toBe(false);
  });

  it("treats a 404 on unsubscribe as already off", () => {
    const next = reducer(
      subscribedState(),
      unsubscribePush.rejected(
        null,
        "req-u",
        { id: "sub-1" },
        { statusCode: 404, success: false, message: "اشتراک پیدا نشد", data: null }
      )
    );

    expect(next.subscribed).toBe(false);
    expect(next.subscriptionId).toBeNull();
    expect(next.endpoint).toBeNull();
    expect(next.unsubscribePending).toBe(false);
    expect(next.error).toBeNull();
  });

  it("keeps the previous subscription and surfaces the server message when unsubscribe fails", () => {
    const failed = reducer(
      subscribedState(),
      unsubscribePush.rejected(
        null,
        "req-u",
        { id: "sub-1" },
        { statusCode: 500, success: false, message: "خطای سرور", data: null }
      )
    );

    expect(failed.subscribed).toBe(true);
    expect(failed.subscriptionId).toBe("sub-1");
    expect(failed.endpoint).toBe(body.endpoint);
    expect(failed.unsubscribePending).toBe(false);
    expect(failed.error).toBe("خطای سرور");
  });

  it("keeps the subscription when the subscribe request fails", () => {
    const failed = reducer(
      subscribedState(),
      subscribePush.rejected(
        new Error("Rejected"),
        "req-s2",
        body,
        { statusCode: 400, success: false, message: "نشانی نامعتبر است", data: null }
      )
    );

    expect(failed.subscribed).toBe(true);
    expect(failed.subscriptionId).toBe("sub-1");
    expect(failed.subscribePending).toBe(false);
    expect(failed.error).toBe("نشانی نامعتبر است");
  });

  it("stores the VAPID key and a Persian fallback when it cannot be fetched", () => {
    const ready = reducer(
      undefined,
      getVapidKey.fulfilled({ publicKey: "BPk" }, "req-k")
    );
    expect(ready.vapidKey).toBe("BPk");
    expect(ready.vapidPending).toBe(false);

    const failed = reducer(
      ready,
      getVapidKey.rejected(new Error("network"), "req-k2")
    );
    expect(failed.vapidPending).toBe(false);
    expect(failed.error).toBe("دریافت کلید اعلان‌ها ناموفق بود.");
  });

  it("clears the error on demand", () => {
    const failed = reducer(
      subscribedState(),
      unsubscribePush.rejected(new Error("Rejected"), "req-u", { id: "sub-1" })
    );
    expect(failed.error).not.toBeNull();
    expect(reducer(failed, clearPushError()).error).toBeNull();
  });
});

describe("persisted push state", () => {
  function rehydrate(
    push: unknown,
    current?: PushSliceState
  ): PushSliceState {
    // Built as a variable: the extra `payload` property is legal on a real
    // rehydrate action, not on a fresh literal typed as UnknownAction.
    const action = {
      type: "persist/REHYDRATE",
      payload: push === undefined ? {} : { push },
    };
    return reducer(current, action);
  }

  it("restores only the id and its flag, never server state, a pending flag or an error", () => {
    const state = rehydrate({
      subscriptionId: "sub-1",
      endpoint: "https://push.example.com/abc",
      subscribed: true,
      userAgent: "TestBrowser/1.0",
      subscribedAt: "2026-12-01T10:00:00.000Z",
      vapidKey: "persisted-key",
      vapidPending: true,
      subscribePending: true,
      unsubscribePending: true,
      error: "stale error",
    });

    expect(state.subscriptionId).toBe("sub-1");
    expect(state.subscribed).toBe(true);
    expect(state.endpoint).toBeNull();
    expect(state.userAgent).toBeNull();
    expect(state.subscribedAt).toBeNull();
    expect(state.vapidKey).toBe("");
    expect(state.vapidPending).toBe(false);
    expect(state.subscribePending).toBe(false);
    expect(state.unsubscribePending).toBe(false);
    expect(state.error).toBeNull();
  });

  it("keeps a fresh VAPID key fetched before rehydration completed", () => {
    const fresh = reducer(
      undefined,
      getVapidKey.fulfilled({ publicKey: "fresh-key" }, "req-k")
    );

    const state = rehydrate({ vapidKey: "persisted-key" }, fresh);

    expect(state.vapidKey).toBe("fresh-key");
  });

  it("does not trust a subscribed flag without its id", () => {
    const state = rehydrate({ subscribed: true, subscriptionId: null });

    expect(state.subscribed).toBe(false);
    expect(state.subscriptionId).toBeNull();
  });

  it("ignores corrupt values instead of persisting them", () => {
    const state = rehydrate({
      subscriptionId: 42,
      endpoint: {},
      subscribed: "yes",
      userAgent: 7,
    });

    expect(state.subscriptionId).toBeNull();
    expect(state.endpoint).toBeNull();
    expect(state.subscribed).toBe(false);
    expect(state.userAgent).toBeNull();
  });

  it("leaves the initial state alone when nothing was persisted", () => {
    expect(rehydrate(undefined)).toEqual(reducer(undefined, { type: "@@INIT" }));
  });
});
