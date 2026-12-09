import { createSlice, PayloadAction } from "@reduxjs/toolkit";

export interface UIState {
  isSidebarFull: boolean;
}

const initialState: UIState = {
  // Expanded by default — a fresh panel opens with full labels, and the choice
  // is persisted by redux-persist for everyone who collapses it afterwards.
  // (A removed `isSidebarMobileOpen` key in older persisted payloads is simply
  // ignored by redux-persist, so dropping it here is a safe no-op on reload.)
  isSidebarFull: true,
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
  },
});

export const { setSidebarSmall, toggleSidebarSmall } = uiSlice.actions;
export default uiSlice.reducer;
