import { configureStore, combineReducers } from "@reduxjs/toolkit";
import userSlice from "./user/userSlice";
import uiSlice from "./ui/uiSlice";
import authSlice from "./auth/authSlice";

import menuSlice from "./menu/menuSlice";
import inventorySlice from "./inventory/inventorySlice";
import mediaSlice from "./media/mediaSlice";
import orderSlice from "./order/orderSlice";
import assistantSlice from "./assistant/assistantSlice";
import pushSlice from "./push/pushSlice";
import subscriptionSlice from "./subscription/subscriptionSlice";
import employeeSlice from "./employee/employeeSlice";
import cashRegisterSlice from "./cashRegister/cashRegisterSlice";
import shiftSlice from "./shift/shiftSlice";
import complaintSlice from "./complaint/complaintSlice";
import messagingSlice from "./messaging/messagingSlice";
import stockProposalSlice from "./stockProposal/stockProposalSlice";
import customerDebtSlice from "./customerDebt/customerDebtSlice";
import ratingSlice from "./rating/ratingSlice";
import recommendationsSlice from "./recommendations/recommendationsSlice";
import reportsSlice from "./reports/reportsSlice";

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

const rootReducer = combineReducers({
  user: userSlice,
  ui: uiSlice,
  auth: authSlice,
  menu: menuSlice,
  inventory: inventorySlice,
  media: mediaSlice,
  order: orderSlice,
  assistant: assistantSlice,
  push: pushSlice,
  subscription: subscriptionSlice,
  employee: employeeSlice,
  cashRegister: cashRegisterSlice,
  shift: shiftSlice,
  complaint: complaintSlice,
  messaging: messagingSlice,
  stockProposal: stockProposalSlice,
  customerDebt: customerDebtSlice,
  rating: ratingSlice,
  recommendations: recommendationsSlice,
  reports: reportsSlice,
});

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

type RootReducerState = ReturnType<typeof rootReducer>;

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
  whitelist: ["ui", "auth", "menu"],
  /**
   * The `menu` slice joins the whitelist for one reason only: the offline
   * last-good cache (issue #66). The transform persists `menuCache` and drops
   * everything else, so a visitor must not wake up to another tab's spinner
   * or failure. Rehydration merges the stored `{ menuCache }` over the slice's
   * initial state (`autoMergeLevel1`), so the live fields always start clean.
   */
  transforms: [menuCacheTransform],
};
const persistedReducer = persistReducer(persistConfig, rootReducer);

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

