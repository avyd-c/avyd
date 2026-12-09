import type { SubscribePushBody } from "@/store/push/action";

/** Minimal PushSubscription shape — avoids dependency on web-push package. */
interface PushSubscription {
  endpoint: string;
  toJSON(): { keys?: { p256dh?: string; auth?: string } };
}

/**
 * Flattens a PushSubscription into the flat DTO expected by POST /push/subscribe.
 * Returns null if the subscription is malformed (missing keys).
 */
export function toSubscribeBody(
  sub: PushSubscription,
  userAgent?: string,
): SubscribePushBody | null {
  const keys = sub.toJSON().keys;
  if (!keys?.p256dh || !keys?.auth) return null;
  return {
    endpoint: sub.endpoint,
    p256dh: keys.p256dh,
    auth: keys.auth,
    userAgent,
  };
}