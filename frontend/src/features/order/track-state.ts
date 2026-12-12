import { statusOf } from "./live-feed";

/**
 * Why a tracking request failed, as the page has to tell them apart.
 *
 * The public tracking page used to show one "order not found" card for every
 * failure, so a dead network or a 500 read as "your order does not exist". The
 * three kinds are the three different things the visitor can do about it:
 *
 * - `not-found`  — the link/token is wrong (404, or any other refusal): going
 *                  home or re-checking the link helps, retrying does not;
 * - `connection` — the request never reached the server (offline, DNS, CORS,
 *                  timeout): check the network and retry;
 * - `temporary`  — the server answered but could not serve (5xx, 429): wait a
 *                  moment and retry.
 *
 * Pure on purpose: no DOM, no store, no React. `statusOf` is the same helper
 * the pollers use, so the envelope (`statusCode`) and a wrapped axios error
 * (`response.status`) are read the same way here as everywhere else.
 */
export type TrackErrorKind = "not-found" | "connection" | "temporary";

/** Classify one rejected tracking request. Never called on success. */
export function classifyTrackError(err: unknown): TrackErrorKind {
  const status = statusOf(err);
  // No HTTP status at all: the response never arrived.
  if (status === undefined) return "connection";
  if (status === 404) return "not-found";
  // A request timeout is a transport problem, not a server one.
  if (status === 408) return "connection";
  // The server is up but cannot serve right now; retrying is the answer.
  if (status === 429 || status >= 500) return "temporary";
  // Any other refusal (400/401/403/...) means this link is not usable.
  return "not-found";
}

/**
 * The state after one tracking request settles: `"ready"` on success, the
 * failure kind otherwise.
 *
 * Overloaded so the caller's own branch is enough: the success path in the
 * page has an order to show, and the catch path only ever gets a kind.
 */
export function trackLoadState(outcome: { ok: true }): "ready";
export function trackLoadState(outcome: {
  ok: false;
  error: unknown;
}): TrackErrorKind;
export function trackLoadState(
  outcome: { ok: true } | { ok: false; error: unknown }
): "ready" | TrackErrorKind {
  return outcome.ok ? "ready" : classifyTrackError(outcome.error);
}
