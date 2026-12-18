import { describe, expect, it, vi } from "vitest";
import {
  deliverNotification,
  orderNotification,
  type NotifyCapabilities,
} from "./notify";

/**
 * The board's notification is fired from inside the feed poller's `try`, so its
 * two rules are the ones that fail silently when wrong: pick the mechanism the
 * browser actually allows (Android Chrome refuses the constructor), and never
 * let a failure escape as a throw. Pure helpers only, no DOM: see
 * `CONVENTIONS-frontend.md`.
 */

const order = { id: "o1", orderNumber: "#1042", customerName: "زهرا" };

describe("orderNotification", () => {
  it("keeps the board's title, body and per-order tag", () => {
    expect(orderNotification(order)).toEqual({
      title: "آوید — سفارش جدید",
      options: { body: "#1042 · زهرا", tag: "order-o1" },
    });
  });
});

describe("deliverNotification", () => {
  it("prefers the service worker when one is available", async () => {
    const showNotification = vi.fn().mockResolvedValue(undefined);
    const Notification = vi.fn();
    const capabilities: NotifyCapabilities = {
      serviceWorker: Promise.resolve({ showNotification }),
      Notification,
    };

    const result = await deliverNotification(
      orderNotification(order),
      capabilities
    );

    expect(showNotification).toHaveBeenCalledWith("آوید — سفارش جدید", {
      body: "#1042 · زهرا",
      tag: "order-o1",
    });
    expect(Notification).not.toHaveBeenCalled();
    expect(result).toEqual({ delivered: true, via: "service-worker" });
  });

  it("falls back to the constructor when there is no service worker", async () => {
    const Notification = vi.fn();

    const result = await deliverNotification(orderNotification(order), {
      Notification,
    });

    expect(Notification).toHaveBeenCalledWith("آوید — سفارش جدید", {
      body: "#1042 · زهرا",
      tag: "order-o1",
    });
    expect(result).toEqual({ delivered: true, via: "notification" });
  });

  it("is a no-op when the browser can do neither", async () => {
    const result = await deliverNotification(orderNotification(order), {});

    expect(result).toEqual({ delivered: false, via: "none" });
  });

  it("swallows a rejected showNotification and does not fall back", async () => {
    const error = new Error("permission denied");
    const showNotification = vi.fn().mockRejectedValue(error);
    const Notification = vi.fn();

    const result = await deliverNotification(orderNotification(order), {
      serviceWorker: Promise.resolve({ showNotification }),
      Notification,
    });

    expect(result).toEqual({ delivered: false, via: "service-worker", error });
    expect(Notification).not.toHaveBeenCalled();
  });

  it("swallows a synchronous throw from showNotification", async () => {
    const error = new Error("boom");
    const showNotification = vi.fn(() => {
      throw error;
    });

    const result = await deliverNotification(orderNotification(order), {
      serviceWorker: Promise.resolve({ showNotification }),
    });

    expect(result).toEqual({ delivered: false, via: "service-worker", error });
  });

  it("swallows a rejected service worker ready promise", async () => {
    const error = new Error("no registration");

    const result = await deliverNotification(orderNotification(order), {
      serviceWorker: Promise.reject(error),
    });

    expect(result).toEqual({ delivered: false, via: "service-worker", error });
  });

  it("swallows the Android Chrome illegal constructor", async () => {
    const error = new TypeError("Illegal constructor");
    const Notification = vi.fn(() => {
      throw error;
    });

    const result = await deliverNotification(orderNotification(order), {
      Notification,
    });

    expect(result).toEqual({ delivered: false, via: "notification", error });
  });
});
