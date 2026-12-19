import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/libs/api";

vi.mock("@/libs/api", () => ({
  api: {
    get: vi.fn(),
    post: vi.fn(),
    delete: vi.fn(),
  },
  unwrap: (envelope: unknown) => (envelope as { data: unknown }).data,
  getErrorMessage: (err: unknown) =>
    (err as { response?: { data?: { message?: string } } } | null)?.response
      ?.data?.message ??
    (err as { message?: string } | null)?.message ??
    "خطای ناشناخته",
  getHttpStatus: (err: unknown) =>
    (err as { response?: { status?: number } })?.response?.status,
}));

import {
  clampSubscriptionsPage,
  useSubscriptionsStore,
} from "./subscriptions-store";

const ID = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";
const PLAN_ID = "7d444840-9dc0-11d1-b245-5ffdce74fad2";

const row = {
  id: ID,
  user: { id: "u1", name: "سارا", phonenumber: "09120000000", role: "user" },
  plan: { id: PLAN_ID, key: "plus", name: "پلاس", price: 129000 },
  planKey: "plus",
  durationInMonths: 1,
  pricePaid: 129000,
  status: "pending",
  startDate: null,
  endDate: null,
};

function envelope<T>(data: T, message: string, meta?: object) {
  return {
    data: {
      success: true,
      data,
      message,
      statusCode: 200,
      ...(meta ? { meta } : {}),
    },
  };
}

describe("subscriptions-store", () => {
  beforeEach(() => {
    useSubscriptionsStore.setState({
      subscriptions: [],
      totalPages: 0,
      pending: false,
      error: null,
    });
    vi.mocked(api.get).mockReset();
    vi.mocked(api.post).mockReset();
    vi.mocked(api.delete).mockReset();
  });

  it("loads the list with pagination meta", async () => {
    vi.mocked(api.get).mockResolvedValue(
      envelope([row], "ok", {
        page: 2,
        limit: 10,
        total: 11,
        totalPages: 2,
      }),
    );
    const ok = await useSubscriptionsStore.getState().fetchSubscriptions(2, 10);
    expect(ok).toBe(true);
    expect(useSubscriptionsStore.getState().subscriptions).toHaveLength(1);
    expect(useSubscriptionsStore.getState().totalPages).toBe(2);
    expect(useSubscriptionsStore.getState().error).toBeNull();
  });

  it("discards a stale list response", async () => {
    const meta = { page: 1, limit: 10, total: 1, totalPages: 1 };
    vi.mocked(api.get)
      .mockResolvedValueOnce(envelope([{ ...row, id: "old" }], "ok", meta))
      .mockResolvedValueOnce(envelope([row], "ok", meta));

    // Both requests start before either resolves: the first is already stale
    // when its continuation runs, so the requestId guard must drop it.
    const stale = useSubscriptionsStore.getState().fetchSubscriptions(1, 10);
    const fresh = useSubscriptionsStore.getState().fetchSubscriptions(2, 10);

    expect(await stale).toBe(false);
    expect(await fresh).toBe(true);
    expect(useSubscriptionsStore.getState().subscriptions).toEqual([row]);
    expect(useSubscriptionsStore.getState().pending).toBe(false);
  });

  it("maps a 404 to the Persian not-found message", async () => {
    vi.mocked(api.get).mockRejectedValue({
      response: { status: 404, data: {} },
    });
    const ok = await useSubscriptionsStore.getState().fetchSubscriptions(1, 10);
    expect(ok).toBe(false);
    expect(useSubscriptionsStore.getState().error).toBe("مورد یافت نشد.");
  });

  it("updates the row in place and merges the server response", async () => {
    useSubscriptionsStore.setState({ subscriptions: [row as never] });
    vi.mocked(api.post).mockResolvedValue(
      envelope(
        { ...row, status: "completed", pricePaid: 1000 },
        "به‌روزرسانی شد",
      ),
    );
    const msg = await useSubscriptionsStore
      .getState()
      .updateSubscription({ id: ID, status: "completed", pricePaid: 1000 });
    expect(msg).toBe("به‌روزرسانی شد");
    expect(vi.mocked(api.post)).toHaveBeenCalledWith(
      "/admin/subscription/update",
      { id: ID, status: "completed", pricePaid: 1000 },
    );
    expect(useSubscriptionsStore.getState().subscriptions[0].status).toBe(
      "completed",
    );
    expect(useSubscriptionsStore.getState().subscriptions[0].pricePaid).toBe(
      1000,
    );
  });

  it("sends only the supported fields and drops empty ones", async () => {
    useSubscriptionsStore.setState({ subscriptions: [row as never] });
    vi.mocked(api.post).mockResolvedValue(
      envelope({ ...row, plan: { ...row.plan, id: PLAN_ID } }, "ذخیره شد"),
    );
    await useSubscriptionsStore.getState().updateSubscription({
      id: ID,
      planId: PLAN_ID,
      durationInMonths: 6,
      pricePaid: 0,
      startDate: "2026-01-01T12:00:00.000Z",
      endDate: "2026-07-01T12:00:00.000Z",
    });
    expect(vi.mocked(api.post)).toHaveBeenCalledWith(
      "/admin/subscription/update",
      {
        id: ID,
        planId: PLAN_ID,
        durationInMonths: 6,
        pricePaid: 0,
        startDate: "2026-01-01T12:00:00.000Z",
        endDate: "2026-07-01T12:00:00.000Z",
      },
    );
  });

  it("leaves the row unchanged when the update fails", async () => {
    useSubscriptionsStore.setState({ subscriptions: [row as never] });
    vi.mocked(api.post).mockRejectedValue({
      response: { status: 429, data: {} },
    });
    const msg = await useSubscriptionsStore
      .getState()
      .updateSubscription({ id: ID, status: "completed" });
    expect(msg).toBeNull();
    const [stored] = useSubscriptionsStore.getState().subscriptions;
    expect(stored.status).toBe("pending");
    expect(stored.pricePaid).toBe(129000);
    expect(useSubscriptionsStore.getState().error).toBe(
      "درخواست‌ها بیش از حد مجاز است. کمی صبر کنید.",
    );
  });
});

describe("clampSubscriptionsPage", () => {
  it("steps back when the last row of the last page is deleted", () => {
    // clamped !== page: the page effect loads page 1, exactly one request.
    expect(clampSubscriptionsPage(2, 2, 0)).toBe(1);
  });

  it("keeps the page when rows remain so it is reloaded once", () => {
    // clamped === page: the caller reloads page 2 directly, exactly one request.
    expect(clampSubscriptionsPage(2, 2, 4)).toBe(2);
    expect(clampSubscriptionsPage(1, 3, 10)).toBe(1);
  });

  it("keeps a middle page that emptied so its shifted rows load", () => {
    expect(clampSubscriptionsPage(2, 5, 0)).toBe(2);
  });

  it("still clamps a page past the end", () => {
    expect(clampSubscriptionsPage(9, 3, 2)).toBe(3);
  });

  it("never drops below the first page", () => {
    expect(clampSubscriptionsPage(1, 0, 0)).toBe(1);
    expect(clampSubscriptionsPage(1, 1, 0)).toBe(1);
  });
});
