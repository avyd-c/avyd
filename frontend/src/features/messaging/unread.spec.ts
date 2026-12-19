import { describe, it, expect } from "vitest";
import {
  UNREAD_COUNT_TTL_MS,
  shouldFetchUnread,
  type UnreadCountRequest,
} from "./unread";

/**
 * The badge is fetched from three mount points that fire together (header,
 * mobile tab bar, «بیشتر»). These cases pin the two promises of the dedupe:
 * a burst costs one request, and a read/forced refresh is never swallowed.
 */

const NOW = 1_700_000_000_000;

const request = (
  over: Partial<UnreadCountRequest> = {}
): UnreadCountRequest => ({
  fetchedAt: null,
  pending: false,
  ...over,
});

describe("shouldFetchUnread", () => {
  it("fetches before the first answer", () => {
    expect(shouldFetchUnread(request(), NOW)).toBe(true);
  });

  it("never starts a second request while one is in flight", () => {
    expect(shouldFetchUnread(request({ pending: true }), NOW)).toBe(false);
    // A stale timestamp does not unlock a second concurrent request…
    expect(
      shouldFetchUnread(
        request({ pending: true, fetchedAt: NOW - UNREAD_COUNT_TTL_MS * 2 }),
        NOW
      )
    ).toBe(false);
    // …and neither does a forced refresh: it waits for the running one.
    expect(
      shouldFetchUnread(request({ pending: true, force: true }), NOW)
    ).toBe(false);
  });

  it("reuses an answer inside the TTL window", () => {
    expect(shouldFetchUnread(request({ fetchedAt: NOW - 1 }), NOW)).toBe(false);
    expect(
      shouldFetchUnread(
        request({ fetchedAt: NOW - UNREAD_COUNT_TTL_MS + 1 }),
        NOW
      )
    ).toBe(false);
  });

  it("refetches on the TTL boundary and beyond it", () => {
    expect(
      shouldFetchUnread(request({ fetchedAt: NOW - UNREAD_COUNT_TTL_MS }), NOW)
    ).toBe(true);
    expect(
      shouldFetchUnread(
        request({ fetchedAt: NOW - UNREAD_COUNT_TTL_MS - 1 }),
        NOW
      )
    ).toBe(true);
  });

  it("honours a caller-supplied TTL", () => {
    expect(
      shouldFetchUnread(request({ fetchedAt: NOW - 999 }), NOW, 1000)
    ).toBe(false);
    expect(
      shouldFetchUnread(request({ fetchedAt: NOW - 1000 }), NOW, 1000)
    ).toBe(true);
  });

  it("lets a forced refresh bypass the TTL", () => {
    expect(
      shouldFetchUnread(request({ fetchedAt: NOW, force: true }), NOW)
    ).toBe(true);
  });

  it("refetches when the clock jumped backwards", () => {
    expect(shouldFetchUnread(request({ fetchedAt: NOW + 1 }), NOW)).toBe(true);
  });
});
