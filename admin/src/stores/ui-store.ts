import { create } from "zustand";
import { persist } from "zustand/middleware";

/** Tri-state theme: follow the OS until the user picks an explicit mode. */
export type ThemeMode = "system" | "light" | "dark";

export function isThemeMode(value: unknown): value is ThemeMode {
  return value === "system" || value === "light" || value === "dark";
}

/** Pure mapping the store and ThemeToggle share: explicit modes win, system
 *  follows the OS preference. */
export function resolveDark(mode: ThemeMode, systemDark: boolean): boolean {
  if (mode === "dark") return true;
  if (mode === "light") return false;
  return systemDark;
}

/** Cycle order for the tri-state toggle: system → light → dark → system. */
export function nextMode(mode: ThemeMode): ThemeMode {
  if (mode === "system") return "light";
  if (mode === "light") return "dark";
  return "system";
}

/**
 * Migrate a persisted v0 store (`{ state: { isDark?: boolean, … } }`) to the
 * tri-state shape. Pure so the spec can pin it: `isDark: true` was an
 * explicit dark choice, anything else falls back to following the system.
 */
export function migrateUiState(
  persistedState: unknown,
): Record<string, unknown> {
  const root = (persistedState ?? {}) as Record<string, unknown>;
  const state = { ...((root.state ?? {}) as Record<string, unknown>) };
  if (!isThemeMode(state.mode)) {
    state.mode = state.isDark === true ? "dark" : "system";
  }
  delete state.isDark;
  return { ...root, state };
}

interface UiState {
  /** Mirrors frontend uiSlice.isSidebarFull (default true, persisted). */
  isSidebarFull: boolean;
  /** Mobile drawer open state — closes on route change (Sidebar does it). */
  isSidebarMobileOpen: boolean;
  /** Class-based dark mode: ThemeToggle flips `<html>.dark`. */
  mode: ThemeMode;
  toggleSidebar: () => void;
  toggleMobileSidebar: () => void;
  setMobileSidebar: (open: boolean) => void;
  setMode: (mode: ThemeMode) => void;
  cycleMode: () => void;
}

export const useUiStore = create<UiState>()(
  persist(
    (set) => ({
      isSidebarFull: true,
      isSidebarMobileOpen: false,
      mode: "system",
      toggleSidebar: () =>
        set((s) => ({ isSidebarFull: !s.isSidebarFull })),
      toggleMobileSidebar: () =>
        set((s) => ({ isSidebarMobileOpen: !s.isSidebarMobileOpen })),
      setMobileSidebar: (open) => set({ isSidebarMobileOpen: open }),
      setMode: (mode) => set({ mode }),
      cycleMode: () => set((s) => ({ mode: nextMode(s.mode) })),
    }),
    {
      name: "admin-ui",
      version: 1,
      migrate: (persistedState) => migrateUiState(persistedState),
    },
  ),
);
