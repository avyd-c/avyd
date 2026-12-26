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

import { useCouponsStore } from "./coupons-store";
import type { Coupon } from "@/schemas/coupon";

const coupon: Coupon = {
  id: "c1",
  code: "SUMMER20",
  type: "percent",
  value: 20,
  maxUses: 100,
  usedCount: 3,
  expiresAt: null,
  applicablePlans: [],
  applicableToOrders: false,
  isActive: true,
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

describe("coupons-store", () => {
  beforeEach(() => {
    useCouponsStore.setState({
      coupons: [],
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
      envelope([coupon], "ok", {
        page: 1,
        limit: 10,
        total: 1,
        totalPages: 1,
      }),
    );
    const ok = await useCouponsStore.getState().fetchCoupons(1, 10);
    expect(ok).toBe(true);
    expect(useCouponsStore.getState().coupons).toEqual([coupon]);
    expect(useCouponsStore.getState().totalPages).toBe(1);
    expect(useCouponsStore.getState().error).toBeNull();
    expect(vi.mocked(api.get).mock.calls[0][0]).toBe("/admin/discounts");
  });

  it("maps a 403 to the Persian forbidden message", async () => {
    vi.mocked(api.get).mockRejectedValue({
      response: { status: 403, data: {} },
    });
    const ok = await useCouponsStore.getState().fetchCoupons(1, 10);
    expect(ok).toBe(false);
    expect(useCouponsStore.getState().error).toBe(
      "دسترسی به این بخش ندارید.",
    );
  });

  it("discards a stale list response", async () => {
    const meta = { page: 1, limit: 10, total: 1, totalPages: 1 };
    vi.mocked(api.get)
      .mockResolvedValueOnce(
        envelope([{ ...coupon, id: "old", code: "OLD" }], "ok", meta),
      )
      .mockResolvedValueOnce(envelope([coupon], "ok", meta));

    // Both requests start before either resolves: the first is already stale
    // when its continuation runs, so the requestId guard must drop it.
    const stale = useCouponsStore.getState().fetchCoupons(1, 10);
    const fresh = useCouponsStore.getState().fetchCoupons(2, 10);

    expect(await stale).toBe(false);
    expect(await fresh).toBe(true);
    expect(useCouponsStore.getState().coupons).toEqual([coupon]);
    expect(useCouponsStore.getState().pending).toBe(false);
  });

  it("prepends the created coupon and returns the server message", async () => {
    vi.mocked(api.post).mockResolvedValue(envelope(coupon, "ایجاد شد"));
    const msg = await useCouponsStore.getState().createCoupon({
      code: "SUMMER20",
      type: "percent",
      value: 20,
      applicablePlans: [],
      applicableToOrders: false,
      isActive: true,
    });
    expect(msg).toBe("ایجاد شد");
    expect(useCouponsStore.getState().coupons[0]).toEqual(coupon);
  });

  it("does not add a row when create fails", async () => {
    useCouponsStore.setState({ coupons: [coupon] });
    vi.mocked(api.post).mockRejectedValue({
      response: { status: 409, data: { message: "کد تخفیف تکراری است" } },
    });
    const msg = await useCouponsStore.getState().createCoupon({
      code: "SUMMER20",
      type: "percent",
      value: 20,
      applicablePlans: [],
      applicableToOrders: false,
      isActive: true,
    });
    expect(msg).toBeNull();
    expect(useCouponsStore.getState().coupons).toEqual([coupon]);
    expect(useCouponsStore.getState().pending).toBe(false);
    expect(useCouponsStore.getState().error).toBe("کد تخفیف تکراری است");
  });

  it("posts the exact update body and swaps the saved row", async () => {
    useCouponsStore.setState({ coupons: [coupon] });
    const saved: Coupon = { ...coupon, isActive: false };
    vi.mocked(api.post).mockResolvedValue(envelope(saved, "به‌روزرسانی شد"));
    const msg = await useCouponsStore
      .getState()
      .updateCoupon({ id: "c1", isActive: false });
    expect(msg).toBe("به‌روزرسانی شد");
    expect(vi.mocked(api.post).mock.calls[0][0]).toBe("/admin/discount/update");
    expect(vi.mocked(api.post).mock.calls[0][1]).toEqual({
      id: "c1",
      isActive: false,
    });
    expect(useCouponsStore.getState().coupons[0]).toEqual(saved);
  });

  it("keeps the row and resets pending when an update fails", async () => {
    useCouponsStore.setState({ coupons: [coupon] });
    vi.mocked(api.post).mockRejectedValue({
      response: { status: 409, data: { message: "کد تخفیف تکراری است" } },
    });
    const msg = await useCouponsStore
      .getState()
      .updateCoupon({ id: "c1", code: "DUPLICATE" });
    expect(msg).toBeNull();
    expect(useCouponsStore.getState().coupons).toEqual([coupon]);
    expect(useCouponsStore.getState().pending).toBe(false);
    expect(useCouponsStore.getState().error).toBe("کد تخفیف تکراری است");
  });

  it("removes the deleted coupon and returns the server message", async () => {
    useCouponsStore.setState({ coupons: [coupon] });
    vi.mocked(api.delete).mockResolvedValue(envelope(null, "حذف شد"));
    const msg = await useCouponsStore.getState().deleteCoupon("c1");
    expect(msg).toBe("حذف شد");
    expect(useCouponsStore.getState().coupons).toEqual([]);
  });
});
