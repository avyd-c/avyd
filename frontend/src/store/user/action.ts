import api from "@/libs/axios";
import axios from "axios";
import { createAsyncThunk } from "@reduxjs/toolkit";
import type { AxiosProgressEvent } from "axios";
import { ErrorResponse, handleError } from "../handleError";
import { reportUploadProgress, resetUploadProgress } from "@/libs/upload-progress";
import { BusinessPayload, ProfileValues } from "../../features/user/schemas";
import type { LoyaltyPayload } from "@/features/loyalty/settings";
import { objectToFormData } from "@/libs/utils";

/**
 * A control the caller left blank has to reach the wire as "not sent", never as
 * an empty string.
 *
 * `UpdateUserInfoDto` marks every one of its fields `@IsOptional()`, which skips
 * validation for `null`/`undefined` only — an empty string still reached
 * `@IsIn`/`@IsEmail`, so saving a form with an untouched select (`businessType`)
 * came back 400. Dropping the key here fixes every blank field at once,
 * `businessType`, `email`, `city` and the rest of them alike.
 *
 * Only strings are dropped: `0`, `false` and `[]` are real values, not blanks.
 */
function withoutBlanks(body: object): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(body)) {
    if (value === undefined || value === null) continue;
    if (typeof value === "string" && value.trim() === "") continue;
    out[key] = value;
  }
  return out;
}

/**
 * The one serialiser behind both `POST /user/update` thunks.
 *
 * `objectToFormData` writes an array as bracket-index paths (`workingDays[0]`),
 * which the backend's multipart interceptor reassembles with lodash `set`. The
 * `${key}[]` loop this replaced wrote a literal `workingDays[]` property name,
 * which `set` takes literally — a `forbidNonWhitelisted` 400 waiting for the
 * first array field. `profileSchema` has none today, which is the only reason
 * it went unnoticed.
 */
function toUpdateFormData(body: object): FormData {
  return objectToFormData(withoutBlanks(body));
}

export const checkPhone = createAsyncThunk(
  "User/",
  async (
    body: {
      phonenumber: string;
    },
    ThunkAPI
  ) => {
    try {
      const response = await api.post("/user/check-phone", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const getUser = createAsyncThunk("User/me", async (body, ThunkAPI) => {
  try {
    const response = await api.get("/user/me");
    return response.data;
  } catch (e) {
    // `/auth/me` is only a fallback for a genuinely missing route (404).
    // A 401/429 must surface as-is: falling back on 401 doubles the 401s and
    // a 429 fallback would burn the throttled refresh path.
    if (axios.isAxiosError(e) && e.response?.status === 404) {
      try {
        const response = await api.get("/auth/me");
        return response.data;
      } catch (fallbackError) {
        return handleError(fallbackError as ErrorResponse, ThunkAPI);
      }
    }
    return handleError(e as ErrorResponse, ThunkAPI);
  }
});

// The two saves are the same endpoint but not the same action: RTK derives the
// action type from the prefix (`User/update/pending`), and `builder.addCase`
// refuses two reducers for one type. Sharing "User/update" threw while the slice
// was being built, which is why neither form had a pending state to read.
export const updateProfileInfo = createAsyncThunk(
  "User/updateProfile",
  async (body: ProfileValues, ThunkAPI) => {
    try {
      const response = await api.post("/user/update", toUpdateFormData(body), {
        onUploadProgress: (e: AxiosProgressEvent) => {
          const total = e.total ?? 0;
          const loaded = e.loaded;
          reportUploadProgress({
            loaded,
            total,
            percent: total > 0 ? Math.round((loaded / total) * 100) : 0,
          });
        },
      });
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    } finally {
      resetUploadProgress();
    }
  }
);

export const updateBusinessInfo = createAsyncThunk(
  "User/updateBusiness",
  async (body: BusinessPayload, ThunkAPI) => {
    try {
      const response = await api.post("/user/update", toUpdateFormData(body), {
        onUploadProgress: (e: AxiosProgressEvent) => {
          const total = e.total ?? 0;
          const loaded = e.loaded;
          reportUploadProgress({
            loaded,
            total,
            percent: total > 0 ? Math.round((loaded / total) * 100) : 0,
          });
        },
      });
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    } finally {
      resetUploadProgress();
    }
  }
);

/**
 * The loyalty config save (#324): the same `POST /user/update` as the business
 * form, but its own action type. RTK derives the action type from the prefix
 * and `builder.addCase` refuses two reducers for one type, so sharing
 * "User/update" would throw while the slice is built (the same reason the
 * profile and business saves are separate).
 */
export const updateLoyaltyInfo = createAsyncThunk(
  "User/updateLoyalty",
  async (body: LoyaltyPayload, ThunkAPI) => {
    try {
      const response = await api.post("/user/update", toUpdateFormData(body));
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

// Distinct action types for the same reason as the update thunks above: the
// user slice registers both, and one shared "User/verify" type would throw
// while the slice is built (#370).
export const verifyEmail = createAsyncThunk(
  "User/verifyEmail",
  async (
    body: {
      otp: string;
      email: string;
    },
    ThunkAPI
  ) => {
    try {
      const response = await api.post("/user/verify-email", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const verifyPhonenumber = createAsyncThunk(
  "User/verifyPhonenumber",
  async (
    body: {
      otp: string;
      phonenumber: string;
    },
    ThunkAPI
  ) => {
    try {
      const response = await api.post("/user/verify-phonenumber", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);
