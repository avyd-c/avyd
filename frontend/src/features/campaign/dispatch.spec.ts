import { describe, expect, it } from "vitest";
import {
  CAMPAIGN_DISPATCH_PAGE_SIZE,
  dispatchCountsSummary,
  dispatchPageInfo,
  dispatchSuccessRate,
  normalizeDispatch,
  readDispatchPage,
} from "./dispatch";

const row = (overrides: Record<string, unknown> = {}) => ({
  _id: "d-1",
  id: "d-1",
  customerId: "c-1",
  recipient: "09120000000",
  channel: "sms",
  status: "sent",
  attempts: 1,
  providerMessageId: "provider-1",
  errorCode: null,
  sentAt: "2026-01-01T00:10:00.000Z",
  createdAt: "2026-01-01T00:00:00.000Z",
  ...overrides,
});

describe("normalizeDispatch", () => {
  it("reads a well-formed row", () => {
    expect(normalizeDispatch(row())).toMatchObject({
      _id: "d-1",
      id: "d-1",
      customerId: "c-1",
      recipient: "09120000000",
      channel: "sms",
      status: "sent",
      attempts: 1,
      sentAt: "2026-01-01T00:10:00.000Z",
    });
  });

  it("drops an id-less row and defaults unknown enums", () => {
    expect(normalizeDispatch({ recipient: "x" })).toBeNull();
    expect(
      normalizeDispatch(row({ _id: "", channel: "fax", status: "bounced", attempts: -2 })),
    ).toMatchObject({
      _id: "d-1",
      channel: "sms",
      status: "pending",
      attempts: 0,
    });
  });
});

describe("readDispatchPage", () => {
  it("reads the paginated envelope", () => {
    const page = readDispatchPage({
      data: [row(), row({ _id: "d-2", id: "d-2", status: "failed" }), { id: "" }],
      meta: { page: 2, limit: 10, total: 31, totalPages: 4 },
    });
    expect(page.items.map((d) => d._id)).toEqual(["d-1", "d-2"]);
    expect(page).toMatchObject({ total: 31, page: 2, limit: 10 });
  });

  it("tolerates a malformed body", () => {
    expect(readDispatchPage({ data: "nope" })).toEqual({
      items: [],
      total: 0,
      page: 1,
      limit: CAMPAIGN_DISPATCH_PAGE_SIZE,
    });
  });
});

describe("dispatchCountsSummary", () => {
  it("zero-fills every status and sums the total", () => {
    expect(
      dispatchCountsSummary({ sent: 8, failed: 2, pending: 1 }),
    ).toEqual({ sent: 8, failed: 2, pending: 1, total: 11 });
    expect(dispatchCountsSummary(null)).toEqual({
      sent: 0,
      failed: 0,
      pending: 0,
      total: 0,
    });
  });

  it("computes the sent share with an empty bar for no rows", () => {
    expect(dispatchSuccessRate({ sent: 8, failed: 2, pending: 0 })).toBe(80);
    expect(dispatchSuccessRate({ sent: 1, failed: 2, pending: 0 })).toBe(33);
    expect(dispatchSuccessRate(null)).toBe(0);
  });
});

describe("dispatchPageInfo", () => {
  it("keeps the page inside the server total", () => {
    expect(dispatchPageInfo(31, 2, 10)).toEqual({
      totalPages: 4,
      safePage: 2,
    });
    expect(dispatchPageInfo(31, 99, 10)).toEqual({
      totalPages: 4,
      safePage: 4,
    });
    expect(dispatchPageInfo(0, 1, 10)).toEqual({
      totalPages: 1,
      safePage: 1,
    });
  });

  it("survives unreadable numbers instead of returning NaN", () => {
    expect(dispatchPageInfo(Number.NaN, Number.NaN, Number.NaN)).toEqual({
      totalPages: 1,
      safePage: 1,
    });
    expect(dispatchPageInfo(31, Number.NaN, 0)).toEqual({
      totalPages: 31,
      safePage: 1,
    });
  });
});
