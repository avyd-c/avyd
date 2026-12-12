import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import "./index.css";
import "react-toastify/dist/ReactToastify.css";
import { isThemeMode, resolveDark } from "@/stores/ui-store";

/**
 * Boot the class-based dark mode before first paint from the persisted
 * ui-store choice (`mode: system|light|dark`), falling back to the OS
 * preference. ThemeToggle owns `<html>.dark` afterwards and keeps following
 * the OS until the user picks an explicit mode.
 */
function readStoredMode(): unknown {
  try {
    const raw = localStorage.getItem("admin-ui");
    if (!raw) return "system";
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    const state = (parsed ?? {}) as {
      state?: { mode?: unknown; isDark?: unknown };
    };
    if (isThemeMode(state.state?.mode)) return state.state.mode;
    // Pre-tri-state stores kept `isDark: boolean`.
    if (state.state?.isDark === true) return "dark";
    return "system";
  } catch {
    return "system";
  }
}

function applyBootTheme() {
  const stored = readStoredMode();
  const mode = isThemeMode(stored) ? stored : "system";
  const systemDark =
    window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
  document.documentElement.classList.toggle(
    "dark",
    resolveDark(mode, systemDark),
  );
}

applyBootTheme();

// Follow the OS live while no explicit choice overrides it.
window.matchMedia
  ?.("(prefers-color-scheme: dark)")
  ?.addEventListener("change", (e) => {
    const stored = readStoredMode();
    if (!isThemeMode(stored) || stored === "system") {
      document.documentElement.classList.toggle("dark", e.matches);
    }
  });

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {/*
     * Admin lives under /admin/ in every environment (Nginx in prod/dev,
     * Vite base in local dev). BrowserRouter needs the same prefix so client
     * routes resolve to the right URLs instead of escaping to the frontend.
     */}
    <BrowserRouter basename="/admin">
      <App />
    </BrowserRouter>
  </StrictMode>,
);
