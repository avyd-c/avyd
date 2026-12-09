import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/libs/api";

vi.mock("@/libs/api", () => ({
  api: {
    get: vi.fn(),
    post: vi.fn(),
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

import { usePlansStore } from "./plans-store";
import type { Plan } from "@/schemas/plan";

/** Seeded shape: free is inactive, its quotas are 0, plus is null = نامحدود. */
const freePlan: Plan = {
  id: "p1",
  key: "free",
  name: "رایگان",
  description: "پلن پایه",
  price: 0,
  sortOrder: 1,
  isActive: false,
  limits: {
    menus: 1,
    categories: 10,
    items: 100,
    orders: false,
    inventory: false,
    receipts: false,
    ai: false,
    aiRequestsPerMonth: 0,
    employees: 0,
    cashRegisters: 0,
  },
};

const plusPlan: Plan = {
  id: "p2",
  key: "plus",
  name: "پلاس",
  description: "برای کسب‌وکارهای کوچک",
  price: 129000,
  sortOrder: 2,
  isActive: true,
  limits: {
    menus: null,
    categories: null,
    items: null,
    orders: true,
    inventory: true,
    receipts: true,
    ai: true,
    aiRequestsPerMonth: 100,
    employees: 2,
    cashRegisters: 2,
  },
};

function envelope<T>(data: T, message: string) {
  return { data: { success: true, data, message, statusCode: 200 } };
}

describe("plans-store", () => {
  beforeEach(() => {
    usePlansStore.setState({ plans: [], pending: false, error: null });
    vi.mocked(api.get).mockReset();
    vi.mocked(api.post).mockReset();
  });

  it("loads every plan, inactive ones included", async () => {
    vi.mocked(api.get).mockResolvedValue(
      envelope([freePlan, plusPlan], "پلن‌ها دریافت شد"),
    );
    const ok = await usePlansStore.getState().fetchPlans();
    expect(ok).toBe(true);
    expect(usePlansStore.getState().plans).toHaveLength(2);
    expect(usePlansStore.getState().plans[0].isActive).toBe(false);
    expect(usePlansStore.getState().error).toBeNull();
  });

  it("sets the error when the list cannot be fetched", async () => {
    vi.mocked(api.get).mockRejectedValue(
      new Error("network down"),
    );
    const ok = await usePlansStore.getState().fetchPlans();
    expect(ok).toBe(false);
    expect(usePlansStore.getState().error).toBe("network down");
    expect(usePlansStore.getState().pending).toBe(false);
  });

  it("replaces only the edited row and returns the server message", async () => {
    usePlansStore.setState({ plans: [freePlan, plusPlan], pending: false, error: null });
    const saved: Plan = { ...plusPlan, price: 159000, name: "پلاس ویژه" };
    vi.mocked(api.post).mockResolvedValue(
      envelope(saved, "پلن به‌روزرسانی شد"),
    );

    const message = await usePlansStore.getState().updatePlan({
      id: "p2",
      name: "پلاس ویژه",
      description: "برای کسب‌وکارهای کوچک",
      price: 159000,
      isActive: true,
    });

    expect(message).toBe("پلن به‌روزرسانی شد");
    const { plans } = usePlansStore.getState();
    expect(plans[0]).toEqual(freePlan);
    expect(plans[1]).toEqual(saved);
  });

  it("sends only the four writable fields plus the id", async () => {
    usePlansStore.setState({ plans: [freePlan], pending: false, error: null });
    vi.mocked(api.post).mockResolvedValue(
      envelope(freePlan, "پلن به‌روزرسانی شد"),
    );

    await usePlansStore.getState().updatePlan({
      id: "p1",
      name: "رایگان",
      description: "پلن پایه",
      price: 0,
      isActive: true,
    });

    expect(vi.mocked(api.post).mock.calls[0][0]).toBe("/admin/plans/update");
    expect(Object.keys(vi.mocked(api.post).mock.calls[0][1] as object).sort()).toEqual([
      "description",
      "id",
      "isActive",
      "name",
      "price",
    ]);
  });

  it("keeps the row untouched and sets the error when the update fails", async () => {
    usePlansStore.setState({ plans: [freePlan, plusPlan], pending: false, error: null });
    vi.mocked(api.post).mockRejectedValue(new Error("پلن یافت نشد"));

    const message = await usePlansStore.getState().updatePlan({
      id: "p2",
      name: "پلاس ویژه",
      description: "",
      price: 1,
      isActive: false,
    });

    expect(message).toBeNull();
    expect(usePlansStore.getState().error).toBe("پلن یافت نشد");
    expect(usePlansStore.getState().plans).toEqual([freePlan, plusPlan]);
    expect(usePlansStore.getState().pending).toBe(false);
  });
});
