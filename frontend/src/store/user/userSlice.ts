import { createSlice, PayloadAction, SerializedError } from "@reduxjs/toolkit";
import {
  getUser,
  updateBusinessInfo,
  updateLoyaltyInfo,
  updateProfileInfo,
  verifyEmail,
  verifyPhonenumber,
} from "./action";
import {
  employeeLogin,
  forgotPassword,
  login,
  logoutAPI,
  setPassword,
  verifyOtp,
} from "../auth/action";

export type UserType = {
  _id: string;
  name: string;
  phonenumber: string;
  email?: string;
  province?: string;
  city?: string;
  logo?: string;
  businessType?: "cafe" | "restaurant" | "fast_food" | "bakery" | "other";
  businessName?: string;
  seatingCapacity?: number;
  workingDays?: ("sat" | "sun" | "mon" | "tue" | "wed" | "thu" | "fri")[];
  /** `HH:MM-HH:MM` per day (#205); an absent day is closed. */
  workingHours?: Record<string, string>;
  ordering_methods?: string[];
  payment_methods?: string[];
  fullAddress?: string;
  location?: [number, number];
  instagramHandle?: string;
  telegramHandle?: string;
  menuLanguages?: string[];
  /**
   * Tenant rates in basis points (10000 = 100%), set through the profile form
   * (#309/#312). Absent means 0 - no service charge, no tax.
   */
  serviceChargeRate?: number;
  taxRate?: number;
  /**
   * Loyalty programme settings (#322/#324), read back from `/user/me`. Basis
   * points for the earn rate (100 = 1%), Toman per point for the redemption
   * value, days until expiry (0 = never).
   */
  loyaltyEnabled?: boolean;
  loyaltyEarnRate?: number;
  loyaltyRedemptionValue?: number;
  loyaltyExpiryDays?: number;
  role: "user" | "admin" | "employee";
  /**
   * Employee capability codes from `EmployeeSerializer`/`GET /auth/me`.
   * Owners and admins bypass capability checks and may not carry this field.
   */
  permissions?: string[];
  password?: boolean;
  currentPlan?: string;
  subscriptionStartDate?: Date;
  subscriptionEndDate?: Date;
};

interface UserSlice {
  user: null | UserType;
  pending: boolean;
  error: SerializedError | null;
}

const initialState: UserSlice = {
  user: null,
  pending: false,
  error: null,
};

function setPending(state: UserSlice) {
  state.pending = true;
  state.error = null;
}

function setRejected(state: UserSlice, error: SerializedError) {
  state.pending = false;
  state.error = error;
}

function setDone(state: UserSlice) {
  state.pending = false;
  state.error = null;
}

export const userSlice = createSlice({
  name: "user",
  initialState,
  reducers: {
    setUser(state, action: PayloadAction<UserType | null>) {
      state.user = action.payload;
    },
  },
  extraReducers: (builder) => {
    builder.addCase(login.pending, (state) => {
      state.pending = true;
      state.error = null;
    });
    builder.addCase(login.fulfilled, (state, action) => {
      state.pending = false;
      state.error = null;
      if (action.payload.data.user.logo)
        action.payload.data.user.logo =
          process.env.NEXT_PUBLIC_API_URL + "/" + action.payload.data.user.logo;
      state.user = action.payload.data.user;
    });
    builder.addCase(login.rejected, (state, action) => {
      state.pending = false;
      state.error = action.error;
    });
    builder.addCase(employeeLogin.pending, (state) => {
      state.pending = true;
      state.error = null;
    });
    builder.addCase(employeeLogin.fulfilled, (state, action) => {
      state.pending = false;
      state.error = null;
      state.user = action.payload.data.user;
    });
    builder.addCase(employeeLogin.rejected, (state, action) => {
      state.pending = false;
      state.error = action.error;
    });
    builder.addCase(verifyOtp.fulfilled, (state, action) => {
      state.pending = false;
      state.error = null;
      if (action.payload.data.user.logo)
        action.payload.data.user.logo =
          process.env.NEXT_PUBLIC_API_URL + "/" + action.payload.data.user.logo;
      state.user = action.payload.data.user;
    });

    builder.addCase(setPassword.pending, (state) => {
      state.pending = true;
      state.error = null;
    });
    builder.addCase(setPassword.fulfilled, (state) => {
      state.pending = false;
      state.error = null;
      if (state.user) state.user = { ...state.user, password: true };
    });
    builder.addCase(setPassword.rejected, (state, action) => {
      state.pending = false;
      state.error = action.error;
    });

    builder.addCase(getUser.pending, (state) => {
      state.pending = true;
      state.error = null;
    });
    builder.addCase(getUser.fulfilled, (state, action) => {
      state.pending = false;
      state.error = null;
      if (action.payload.data.user.logo)
        action.payload.data.user.logo =
          process.env.NEXT_PUBLIC_API_URL + "/" + action.payload.data.user.logo;
      state.user = action.payload.data.user;
    });
    builder.addCase(getUser.rejected, (state, action) => {
      state.pending = false;
      state.error = action.error;
    });
    builder.addCase(logoutAPI.fulfilled, (state) => {
      state.pending = false;
      state.error = null;
      state.user = null;
    });

    // The two save forms gate their submit button on `state.user.pending`; with
    // no case here the flag never flipped and the button showed no pending
    // state at all. `fulfilled` is the load-bearing one: `ProfileForm` does NOT
    // refetch the user when the change sent an OTP (the backend holds the new
    // address back until the code lands), so without this case nothing would
    // ever clear `pending` on that path and the button would stay disabled on
    // "لطفا صبر کنید..." until the user navigated away.
    for (const thunk of [
      updateProfileInfo,
      updateBusinessInfo,
      updateLoyaltyInfo,
    ]) {
      builder.addCase(thunk.pending, setPending);
      builder.addCase(thunk.fulfilled, (state) => setDone(state));
      builder.addCase(thunk.rejected, (state, action) =>
        setRejected(state, action.error)
      );
    }

    // #370: the OTP verify button gates on this same flag. Without a case for
    // the verify thunks it never flipped, so the button stayed enabled and
    // every tap fired the rate-limited verification endpoint again.
    // `forgotPassword` is the OTP action of the change-password caller and
    // lands here beside the other account/auth thunks registered above.
    for (const thunk of [verifyEmail, verifyPhonenumber, forgotPassword]) {
      builder.addCase(thunk.pending, setPending);
      builder.addCase(thunk.fulfilled, (state) => setDone(state));
      builder.addCase(thunk.rejected, (state, action) =>
        setRejected(state, action.error)
      );
    }
  },
});

export const { setUser } = userSlice.actions;
export default userSlice.reducer;
