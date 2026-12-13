import { configureStore } from "@reduxjs/toolkit";
import { sessionReducer, type RootReducerState } from "./rootReducer";

import {
  persistReducer,
  createTransform,
  FLUSH,
  REHYDRATE,
  PAUSE,
  PERSIST,
  PURGE,
  REGISTER,
} from "redux-persist";
import type { PersistConfig } from "redux-persist";
import createWebStorage from "redux-persist/lib/storage/createWebStorage";
import type { MenuState } from "./menu/menuSlice";
import { initialMenuState } from "./menu/menuSlice";

const createNoopStorage = () => {
  return {
    getItem(): Promise<null> {
      return Promise.resolve(null);
    },
    setItem(_key: string, value: string): Promise<string> {
      return Promise.resolve(value);
    },
    removeItem(): Promise<void> {
      return Promise.resolve();
    },
  };
};

const storage =
  typeof window !== "undefined"
    ? createWebStorage("local")
    : createNoopStorage();

/**
 * Persist only the offline last-good menu cache (issue #66), never the live
 * fields: a reload keeps once-seen public menus but never `pending` / `error`.
 */
const menuCacheTransform = createTransform<MenuState, Partial<MenuState>>(
  (inbound) => ({ menuCache: inbound.menuCache ?? {} }),
  (outbound) => ({
    ...initialMenuState,
    menuCache: (outbound && outbound.menuCache) || {},
  }),
  { whitelist: ["menu"] }
);

const persistConfig: PersistConfig<RootReducerState> = {
  key: "root",
  storage,
  version: 1,
  whitelist: ["ui", "auth", "menu", "push"],
  /**
   * The `menu` slice joins the whitelist for one reason only: the offline
   * last-good cache (issue #66). The transform persists `menuCache` and drops
   * everything else, so a visitor must not wake up to another tab's spinner
   * or failure. Rehydration merges the stored `{ menuCache }` over the slice's
   * initial state (`autoMergeLevel1`), so the live fields always start clean.
   */
  transforms: [menuCacheTransform],
};
const persistedReducer = persistReducer(persistConfig, sessionReducer);

export const Store = configureStore({
  reducer: persistedReducer,
  middleware: (getDefaultMiddleware) =>
    getDefaultMiddleware({
      serializableCheck: {
        ignoredActions: [FLUSH, REHYDRATE, PAUSE, PERSIST, PURGE, REGISTER],
      },
    }),
});

export type AppStore = typeof Store;

export type RootState = ReturnType<AppStore["getState"]>;
export type AppDispatch = AppStore["dispatch"];

