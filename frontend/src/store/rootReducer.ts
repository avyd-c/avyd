import {
  combineReducers,
  createAction,
  type UnknownAction,
} from "@reduxjs/toolkit";
import userSlice from "./user/userSlice";
import uiSlice from "./ui/uiSlice";
import authSlice, { logout } from "./auth/authSlice";
import { logoutAPI } from "./auth/action";

import menuSlice from "./menu/menuSlice";
import inventorySlice from "./inventory/inventorySlice";
import tablesSlice from "./tables/tablesSlice";
import expenseSlice from "./expense/expenseSlice";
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
import customerSlice from "./customer/customerSlice";
import ratingSlice from "./rating/ratingSlice";
import recommendationsSlice from "./recommendations/recommendationsSlice";
import reportsSlice from "./reports/reportsSlice";
import profitLossSlice from "./reports/profitLossSlice";
import kitchenSlice from "./kitchen/kitchenSlice";
import stationSlice from "./station/stationSlice";
import supplierSlice from "./supplier/supplierSlice";
import purchaseOrderSlice from "./purchaseOrder/purchaseOrderSlice";
import inventoryCountSlice from "./inventoryCount/inventoryCountSlice";
import campaignSlice from "./campaign/campaignSlice";

/**
 * Global reset, dispatched by anything that ends a session. Reducers cannot
 * clear their siblings, so the reset happens one level above `combineReducers`.
 */
export const resetAll = createAction("session/resetAll");

export const rootReducer = combineReducers({
  user: userSlice,
  ui: uiSlice,
  auth: authSlice,
  menu: menuSlice,
  inventory: inventorySlice,
  tables: tablesSlice,
  expense: expenseSlice,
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
  customer: customerSlice,
  rating: ratingSlice,
  recommendations: recommendationsSlice,
  reports: reportsSlice,
  profitLoss: profitLossSlice,
  kitchen: kitchenSlice,
  station: stationSlice,
  supplier: supplierSlice,
  purchaseOrder: purchaseOrderSlice,
  inventoryCount: inventoryCountSlice,
  campaign: campaignSlice,
});

export type RootReducerState = ReturnType<typeof rootReducer>;

/**
 * Every path that ends a session: the logout button (`logoutAPI`), a 401 in
 * `handleError` and a failed session restore (`logout`) — plus the explicit
 * `resetAll` action for callers outside the auth flow.
 */
const sessionEndActions = new Set<string>([
  logout.type,
  // `pending` clears the store synchronously with the click: the user can
  // switch accounts before the logout request resolves, and no intermediate
  // render may show the previous owner's data.
  logoutAPI.pending.type,
  logoutAPI.fulfilled.type,
  logoutAPI.rejected.type,
  resetAll.type,
]);

export function sessionReducer(
  state: RootReducerState | undefined,
  action: UnknownAction
): RootReducerState {
  if (!sessionEndActions.has(action.type)) return rootReducer(state, action);

  // Seed from a neutral action: feeding `action` here would re-run the
  // logout thunk's own reducers (e.g. `logoutAPI.rejected` sets auth.error).
  const fresh = rootReducer(undefined, { type: "@@avyd/INIT" });
  if (!state) return fresh;

  // `ui` is the one persisted user preference (`isSidebarFull`); it must
  // survive a logout. `auth` returns signed-out, and `menu` drops the offline
  // cache with the rest of the domain state so one business's data cannot be
  // rendered for the next account. `_persist` is managed by persistReducer,
  // which strips it before calling this reducer and restores it afterwards.
  return { ...fresh, ui: state.ui };
}
