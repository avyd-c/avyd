import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/libs/api";

vi.mock("@/libs/api", () => ({
  api: {
    post: vi.fn(),
    get: vi.fn(),
  },
  unwrap: (envelope: unknown) =>
    (envelope as { data: unknown }).data,
}));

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

  it("clears the user when /auth/me rejects (e.g. expired cookies)", async () => {
    useAuthStore.setState({ user, pending: false });
    vi.mocked(api.get).mockRejectedValue(new Error("401"));
    const ok = await useAuthStore.getState().fetchMe();
    expect(ok).toBe(false);
    expect(useAuthStore.getState().user).toBeNull();
  });

  it("clears the user on logout", async () => {
    useAuthStore.setState({ user, pending: false });
    vi.mocked(api.post).mockResolvedValue({ data: {} });
    await useAuthStore.getState().logout();
    expect(useAuthStore.getState().user).toBeNull();
  });
});
