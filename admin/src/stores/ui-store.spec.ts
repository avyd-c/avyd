import { beforeEach, describe, expect, it } from "vitest";
import {
  migrateUiState,
  nextMode,
  resolveDark,
  type ThemeMode,
} from "./ui-store";

describe("ui-store", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let useUiStore: any;

  beforeEach(async () => {
    const store: Record<string, string> = {};
    (globalThis as { window?: unknown }).window = globalThis;
    (globalThis as { localStorage?: Storage }).localStorage = {
      getItem: (k: string) => store[k] ?? null,
      setItem: (k: string, v: string) => {
        store[k] = v;
      },
      removeItem: (k: string) => {
        delete store[k];
      },
      clear: () => {
        for (const k in store) delete store[k];
      },
      key: (i: number) => Object.keys(store)[i] ?? null,
      get length() {
        return Object.keys(store).length;
      },
    } as Storage;
    ({ useUiStore } = await import("./ui-store"));
    useUiStore.setState({
      isSidebarFull: true,
      isSidebarMobileOpen: false,
      mode: "system" as ThemeMode,
    });
  });

  it("defaults to following the system theme", () => {
    expect(useUiStore.getState().mode).toBe("system");
  });

  it("toggles the sidebar", () => {
    useUiStore.getState().toggleSidebar();
    expect(useUiStore.getState().isSidebarFull).toBe(false);
  });

  it("sets an explicit theme mode", () => {
    useUiStore.getState().setMode("dark");
    expect(useUiStore.getState().mode).toBe("dark");
  });

  it("cycles system -> light -> dark -> system", () => {
    const { cycleMode } = useUiStore.getState();
    cycleMode();
    expect(useUiStore.getState().mode).toBe("light");
    cycleMode();
    expect(useUiStore.getState().mode).toBe("dark");
    cycleMode();
    expect(useUiStore.getState().mode).toBe("system");
  });

  it("sets the mobile sidebar state explicitly", () => {
    useUiStore.getState().setMobileSidebar(true);
    expect(useUiStore.getState().isSidebarMobileOpen).toBe(true);
  });
});

describe("resolveDark", () => {
  it.each([
    ["dark", true, true],
    ["dark", false, true],
    ["light", true, false],
    ["light", false, false],
    ["system", true, true],
    ["system", false, false],
  ] as Array<[ThemeMode, boolean, boolean]>)(
    "mode %s with systemDark=%s resolves to %s",
    (mode, systemDark, expected) => {
      expect(resolveDark(mode, systemDark)).toBe(expected);
    },
  );
});

describe("nextMode", () => {
  it("walks system -> light -> dark -> system", () => {
    expect(nextMode("system")).toBe("light");
    expect(nextMode("light")).toBe("dark");
    expect(nextMode("dark")).toBe("system");
  });
});

describe("migrateUiState", () => {
  it("keeps a v0 explicit dark choice", () => {
    const out = migrateUiState({ state: { isDark: true } }) as {
      state: { mode: unknown; isDark?: unknown };
    };
    expect(out.state.mode).toBe("dark");
    expect("isDark" in out.state).toBe(false);
  });

  it("falls back to system when v0 was not dark", () => {
    for (const persisted of [
      { state: { isDark: false } },
      { state: {} },
      null,
    ]) {
      const out = migrateUiState(persisted) as {
        state: { mode: unknown; isDark?: unknown };
      };
      expect(out.state.mode).toBe("system");
      expect("isDark" in out.state).toBe(false);
    }
  });
});
