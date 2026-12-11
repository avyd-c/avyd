import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/libs/api";

vi.mock(import("@/libs/api"), async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    api: {
      post: vi.fn(),
      get: vi.fn(),
    } as unknown as typeof actual.api,
    unwrap: ((envelope: { data: unknown }) =>
      envelope.data) as unknown as typeof actual.unwrap,
  };
});

import { useAuthStore } from "./auth-store";

const user = {
  _id: "u1",
  name: "مدیر",
  phonenumber: "09121234567",
  role: "admin",
};

describe("auth-store", () => {
  beforeEach(() => {
    useAuthStore.setState({ user: null, pending: false });
    vi.mocked(api.post).mockReset();
    vi.mocked(api.get).mockReset();
  });

  it("stores the user on a successful login", async () => {
    vi.mocked(api.post).mockResolvedValue({
      data: { success: true, data: { user }, message: "", statusCode: 200 },
    });
    await useAuthStore.getState().login("09121234567", "secret");
    expect(useAuthStore.getState().user?.role).toBe("admin");
  });

  it("throws and keeps the user null on a failed login", async () => {
    vi.mocked(api.post).mockRejectedValue(new Error("bad credentials"));
    await expect(
      useAuthStore.getState().login("09121234567", "wrong"),
    ).rejects.toThrow("bad credentials");
    expect(useAuthStore.getState().user).toBeNull();
  });

  it("rejects a non-admin login, logs out and clears the session", async () => {
    vi.mocked(api.post)
      .mockResolvedValueOnce({
        data: {
          success: true,
          data: { user: { ...user, role: "user" } },
          message: "",
          statusCode: 200,
        },
      })
      .mockResolvedValueOnce({ data: {} });

    await expect(
      useAuthStore.getState().login("09121234567", "secret"),
    ).rejects.toThrow("دسترسی ندارید");

    expect(api.post).toHaveBeenCalledTimes(2);
    expect(api.post).toHaveBeenNthCalledWith(2, "/auth/logout", {});
    expect(useAuthStore.getState().user).toBeNull();
    expect(useAuthStore.getState().pending).toBe(false);
  });

  it("still rejects and clears a non-admin session when logout fails", async () => {
    vi.mocked(api.post)
      .mockResolvedValueOnce({
        data: {
          success: true,
          data: { user: { ...user, role: "employee" } },
          message: "",
          statusCode: 200,
        },
      })
      .mockRejectedValueOnce(new Error("logout unavailable"));

    await expect(
      useAuthStore.getState().login("09121234567", "secret"),
    ).rejects.toThrow("دسترسی ندارید");
    expect(useAuthStore.getState().user).toBeNull();
  });

  it("does not log out an admin on a successful login", async () => {
    vi.mocked(api.post).mockResolvedValue({
      data: { success: true, data: { user }, message: "", statusCode: 200 },
    });
    await useAuthStore.getState().login("09121234567", "secret");
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(useAuthStore.getState().user).toEqual(user);
  });

  it("loads the user from /auth/me", async () => {
    vi.mocked(api.get).mockResolvedValue({
      data: {
        success: true,
        data: { user },
        message: "",
        statusCode: 200,
      },
    });
    const ok = await useAuthStore.getState().fetchMe();
    expect(ok).toBe(true);
    expect(useAuthStore.getState().user?.name).toBe("مدیر");
  });

  it("clears the user on 401 from /auth/me (refresh exhausted)", async () => {
    useAuthStore.setState({ user, pending: false });
    vi.mocked(api.get).mockRejectedValue({ response: { status: 401 } });
    const ok = await useAuthStore.getState().fetchMe();
    expect(ok).toBe(false);
    expect(useAuthStore.getState().user).toBeNull();
  });

  it.each([500, 502, 504, 429])(
    "keeps the user on a transient %i from /auth/me",
    async (status) => {
      useAuthStore.setState({ user, pending: false, error: null });
      vi.mocked(api.get).mockRejectedValue({
        response: { status, data: { message: "خطای موقتی" } },
      });
      const ok = await useAuthStore.getState().fetchMe();
      expect(ok).toBe(false);
      expect(useAuthStore.getState().user).toEqual(user);
      expect(useAuthStore.getState().error).toBe("خطای موقتی");
    },
  );

  it("keeps the user on a network failure from /auth/me", async () => {
    useAuthStore.setState({ user, pending: false, error: null });
    vi.mocked(api.get).mockRejectedValue(new Error("Network Error"));
    const ok = await useAuthStore.getState().fetchMe();
    expect(ok).toBe(false);
    expect(useAuthStore.getState().user).toEqual(user);
    expect(useAuthStore.getState().error).toBe("Network Error");
  });

  it("keeps the user on a thunk-style envelope rejection", async () => {
    useAuthStore.setState({ user, pending: false, error: null });
    vi.mocked(api.get).mockRejectedValue({
      statusCode: 502,
      message: "درخواست ناموفق بود",
    });
    const ok = await useAuthStore.getState().fetchMe();
    expect(ok).toBe(false);
    expect(useAuthStore.getState().user).toEqual(user);
    expect(useAuthStore.getState().error).toBe("درخواست ناموفق بود");
  });

  it("clears the user on logout", async () => {
    useAuthStore.setState({ user, pending: false });
    vi.mocked(api.post).mockResolvedValue({ data: {} });
    await useAuthStore.getState().logout();
    expect(useAuthStore.getState().user).toBeNull();
  });
});
