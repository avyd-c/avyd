import { beforeEach, describe, expect, it } from "vitest";
import { useUsersStore, type AdminUser } from "./users-store";

const user: AdminUser = { _id: "u1", name: "سارا", phonenumber: "09120000000", role: "user" };

describe("users-store", () => {
  beforeEach(() => {
    useUsersStore.setState({ users: [], totalPages: 0, pending: false });
  });

  it("stores the list and page count", () => {
    useUsersStore.getState().setUsers([user], 3);
    expect(useUsersStore.getState().users).toEqual([user]);
    expect(useUsersStore.getState().totalPages).toBe(3);
  });

  it("toggles pending", () => {
    useUsersStore.getState().setPending(true);
    expect(useUsersStore.getState().pending).toBe(true);
    useUsersStore.getState().setPending(false);
    expect(useUsersStore.getState().pending).toBe(false);
  });
});
