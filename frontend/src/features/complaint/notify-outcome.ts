import type { ComplaintNotification } from "./schemas";

/**
 * What the owner should be told after `POST /complaint/notify` (#296).
 *
 * Pure and dictionary-free on purpose: the dashboard is Persian by design, so
 * the wording stays at the call site and only the decision is testable here.
 *
 * - `sent` — the message went out on `channel`;
 * - `not-notified` — the server answered 200 with `notified: false`: the
 *   reply is already saved, only the delivery failed (warn, never error);
 * - `rejected` — no usable result (the request failed, or the body was empty),
 *   so the caller shows the server's error instead.
 */
export type NotifyOutcome =
  | { kind: "sent"; channel: "sms" | "email" }
  | { kind: "not-notified"; channel: "sms" | "email" }
  | { kind: "rejected" };

export function notifyOutcome(
  result: ComplaintNotification | null | undefined,
): NotifyOutcome {
  if (!result) return { kind: "rejected" };
  const channel = result.channel === "email" ? "email" : "sms";
  return result.notified
    ? { kind: "sent", channel }
    : { kind: "not-notified", channel };
}
