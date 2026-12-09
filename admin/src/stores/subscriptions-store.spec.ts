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

import { useSubscriptionsStore } from "./subscriptions-store";

const row = {
  id: "s1",
  user: { id: "u1", name: "سارا", phonenumber: "09120000000", role: "user" },
  plan: { id: "p1", key: "plus", name: "پلاس", price: 129000 },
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

  it("maps a 404 to the Persian not-found message", async () => {
    vi.mocked(api.get).mockRejectedValue({
      response: { status: 404, data: {} },
    });
    const ok = await useSubscriptionsStore.getState().fetchSubscriptions(1, 10);
    expect(ok).toBe(false);
    expect(useSubscriptionsStore.getState().error).toBe("مورد یافت نشد.");
  });

  it("updates the row status in place", async () => {
    useSubscriptionsStore.setState({ subscriptions: [row as never] });
    vi.mocked(api.post).mockResolvedValue(
      envelope({ ...row, status: "completed" }, "به‌روزرسانی شد"),
    );
    const msg = await useSubscriptionsStore
      .getState()
      .updateSubscription("s1", "completed");
    expect(msg).toBe("به‌روزرسانی شد");
    expect(useSubscriptionsStore.getState().subscriptions[0].status).toBe(
      "completed",
    );
  });
});
