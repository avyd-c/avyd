import { create } from "zustand";

interface AdminUser {
  _id: string;
  name: string;
  phonenumber: string;
  role: string;
  isActive?: boolean;
}

export type { AdminUser };

interface UsersState {
  users: AdminUser[];
  totalPages: number;
  pending: boolean;
  setUsers: (users: AdminUser[], totalPages: number) => void;
  setPending: (pending: boolean) => void;
}

/**
 * Client state only. Server state (fetch list, delete) lives next to
 * the page that uses it until the team decides on TanStack Query —
 * do NOT recreate the frontend's Redux slices here (see README).
 */
export const useUsersStore = create<UsersState>((set) => ({
  users: [],
  totalPages: 0,
  pending: false,
  setUsers: (users, totalPages) => set({ users, totalPages }),
  setPending: (pending) => set({ pending }),
}));
