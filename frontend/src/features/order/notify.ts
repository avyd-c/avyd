/**
 * The order-arrival browser notification, as a decision plus injected
 * browser capabilities.
 *
 * `new Notification(...)` is illegal on Android Chrome (a TypeError -
 * "Illegal constructor"), because mobile browsers require
 * `ServiceWorkerRegistration.showNotification`. The owner board raises the
 * notification from inside the feed poller's `try`, so an uncaught throw is
 * read as a failed poll: backoff starts and the refetch for the change that
 * just arrived is skipped (#369).
 *
 * Everything here is a pure function of its arguments - no `window`, no
 * `navigator`, no timers - so the decision is pinned by `notify.spec.ts` in a
 * Node environment, and every failure is swallowed into a result instead of
 * reaching the poller.
 */

/** The subset of `NotificationOptions` the board sets. */
export interface NotifyOptions {
  body: string;
  tag: string;
}

export interface NotifyPayload {
  title: string;
  options: NotifyOptions;
}

/** The one method the service-worker path needs from a registration. */
export interface ShowNotificationLike {
  showNotification(
    title: string,
    options?: NotifyOptions
  ): Promise<void> | void;
}

/**
 * What the browser can do. A mechanism is available exactly when its entry is
 * present: the page builds this from `window.Notification` and
 * `navigator.serviceWorker`, and the spec passes fakes.
 */
export interface NotifyCapabilities {
  /** `navigator.serviceWorker.ready`, only when a worker is supported. */
  serviceWorker?: Promise<ShowNotificationLike> | null;
  /** The `Notification` constructor, only when the browser exposes one. */
  Notification?: ((title: string, options: NotifyOptions) => unknown) | null;
}

/** The mechanisms that can actually show a notification. */
type NotificationVia = "service-worker" | "notification";

/** What happened. A failure is reported here, never as a rejection. */
export type NotificationResult =
  | { delivered: true; via: NotificationVia }
  | { delivered: false; via: NotificationVia; error: unknown }
  | { delivered: false; via: "none" };

/** The title, body and per-order tag the board has always shown. */
export function orderNotification(order: {
  id: string;
  orderNumber: string;
  customerName: string;
}): NotifyPayload {
  return {
    title: "آوید — سفارش جدید",
    options: {
      body: `${order.orderNumber} · ${order.customerName}`,
      tag: `order-${order.id}`,
    },
  };
}

/**
 * Shows one notification through the best available mechanism: the service
 * worker first (the only path Android Chrome allows), the constructor as the
 * fallback, nothing when neither exists. A throw or rejection from either is
 * caught and reported in the result - it must never fail the poll that asked
 * for it.
 */
export async function deliverNotification(
  payload: NotifyPayload,
  capabilities: NotifyCapabilities = {}
): Promise<NotificationResult> {
  const { serviceWorker, Notification: Constructor } = capabilities;

  if (serviceWorker) {
    try {
      const registration = await serviceWorker;
      await registration.showNotification(payload.title, payload.options);
      return { delivered: true, via: "service-worker" };
    } catch (error) {
      return { delivered: false, via: "service-worker", error };
    }
  }

  if (Constructor) {
    try {
      Constructor(payload.title, payload.options);
      return { delivered: true, via: "notification" };
    } catch (error) {
      return { delivered: false, via: "notification", error };
    }
  }

  return { delivered: false, via: "none" };
}
