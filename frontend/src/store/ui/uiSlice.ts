import { createSlice, PayloadAction } from "@reduxjs/toolkit";

export interface UIState {
  isSidebarFull: boolean;
  /**
   * The owner closed the dashboard first-run checklist. It lives in `ui` on
   * purpose: that slice is the persisted preference bucket, so the guide stays
   * closed across reloads instead of greeting the same owner every visit.
   */
  onboardingDismissed: boolean;
  /**
   * The owner opened a menu's QR page at least once. The first-run checklist
   * reads it as the QR step's completion: a menu existing only makes the QR
   * *available*, it does not prove anyone looked at it.
   */
  qrSeen: boolean;
}

const initialState: UIState = {
  // Expanded by default — a fresh panel opens with full labels, and the choice
  // is persisted by redux-persist for everyone who collapses it afterwards.
  // (A removed `isSidebarMobileOpen` key in older persisted payloads is simply
  // ignored by redux-persist, so dropping it here is a safe no-op on reload.)
  isSidebarFull: true,
  // A persisted payload from before this key existed rehydrates without it;
  // `undefined` reads as "not dismissed", which is the correct default.
  onboardingDismissed: false,
  // Same for a pre-existing payload: absent means "QR not seen yet".
  qrSeen: false,
};

const uiSlice = createSlice({
  name: "ui",
  initialState,
  reducers: {
    toggleSidebarSmall: (state) => {
      state.isSidebarFull = !state.isSidebarFull;
    },
    setSidebarSmall: (state, action: PayloadAction<boolean>) => {
      state.isSidebarFull = action.payload;
    },
    dismissOnboarding: (state) => {
      state.onboardingDismissed = true;
    },
    // Idempotent on purpose: every visit to a QR page dispatches it, and only
    // the first one has anything to change.
    markQrSeen: (state) => {
      state.qrSeen = true;
    },
  },
});

export const {
  setSidebarSmall,
  toggleSidebarSmall,
  dismissOnboarding,
  markQrSeen,
} = uiSlice.actions;
export default uiSlice.reducer;
