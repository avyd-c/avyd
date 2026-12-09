import api from "@/libs/axios";
import { createAsyncThunk } from "@reduxjs/toolkit";
import type { AxiosProgressEvent } from "axios";
import { reportUploadProgress, resetUploadProgress } from "@/libs/upload-progress";
import type { UploadProgress } from "@/libs/upload-progress";
import { ErrorResponse, handleError } from "../handleError";
import { objectToFormData } from "@/libs/utils";
import {
  cerateCategoryValues,
  cerateItemValues,
  cerateMenuValues,
  MenuTranslateArgs,
  MenuTranslateMenuArgs,
  updateCategoryValues,
  updateItemValues,
  updateMenuValues,
} from "@/features/menu/schemas";
import type { RecipePayload } from "@/features/inventory/recipe-draft";

/**
 * An item may carry its recipe on the same request, so the item and its
 * ingredients are one save from the owner's point of view. The backend treats
 * an absent recipe as "keep the stored one".
 */
export type ItemBody<T> = T & { recipe?: RecipePayload };

export const createMenu = createAsyncThunk(
  "menu/createMenu",
  async (body: cerateMenuValues, ThunkAPI) => {
    try {
      const formData = objectToFormData(body);

      const response = await api.post("/menu/create", formData, {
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

export interface GetMenusArgs {
  page?: number;
  limit?: number;
  search?: string;
}

export const getMenus = createAsyncThunk(
  "menu/getMenus",
  async (args: GetMenusArgs | undefined, ThunkAPI) => {
    try {
      const response = await api.get("/menu", {
        params: {
          ...(args?.page !== undefined ? { page: args.page } : {}),
          ...(args?.limit !== undefined ? { limit: args.limit } : {}),
          ...(args?.search?.trim() ? { search: args.search.trim() } : {}),
        },
      });
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const getMenu = createAsyncThunk(
  "menu/getMenu",
  async (id: string, ThunkAPI) => {
    try {
      const response = await api.get(`/menu/${id}`);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const getPublicMenu = createAsyncThunk(
  "menu/getPublicMenu",
  async (slug: string, ThunkAPI) => {
    try {
      const response = await api.get(
        `/menu/public/${encodeURIComponent(slug)}`
      );
      return response.data;
    } catch (error) {
      // Public route: never log the visitor out on auth errors.
      const err = error as ErrorResponse;
      return ThunkAPI.rejectWithValue(
        err.response?.data || "خطای ناشناخته رخ داد."
      );
    }
  }
);

export const updateMenu = createAsyncThunk(
  "menu/updateMenu",
  async (body: updateMenuValues, ThunkAPI) => {
    try {
      const formData = objectToFormData(body);

      const response = await api.post("/menu/update", formData, {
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

export const deleteMenu = createAsyncThunk(
  "menu/deleteMenu",
  async (id: string, ThunkAPI) => {
    try {
      const response = await api.delete(`/menu/${id}`);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

//category

export const createCategory = createAsyncThunk(
  "menu/createCategory",
  async (body: cerateCategoryValues, ThunkAPI) => {
    try {
      const formData = objectToFormData(body);

      const response = await api.post("/category/create", formData, {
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

export const updateCategory = createAsyncThunk(
  "menu/updateCategory",
  async (body: updateCategoryValues, ThunkAPI) => {
    try {
      const formData = objectToFormData(body);

      const response = await api.post("/category/update", formData, {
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

export const deleteCategory = createAsyncThunk(
  "menu/deleteCategory",
  async (id: string, ThunkAPI) => {
    try {
      const response = await api.delete(`/category/${id}`);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

//items

// Re-exported from the canonical `libs/upload-progress` so existing
// `store/menu/action` type imports keep working.
export type { UploadProgress };

interface CreateItemArgs {
  body: ItemBody<cerateItemValues>;
  onProgress?: (progress: UploadProgress) => void;
  signal?: AbortSignal;
}

interface UpdateItemArgs {
  body: ItemBody<updateItemValues>;
  onProgress?: (progress: UploadProgress) => void;
  signal?: AbortSignal;
}

export const createItem = createAsyncThunk(
  "menu/createItem",
  async ({ body, onProgress, signal }: CreateItemArgs, ThunkAPI) => {
    try {
      const formData = objectToFormData(body);

      const response = await api.post("/item/create", formData, {
        signal,
        onUploadProgress: (e: AxiosProgressEvent) => {
          const total = e.total ?? 0;
          const loaded = e.loaded;
          onProgress?.({
            loaded,
            total,
            percent: total > 0 ? Math.round((loaded / total) * 100) : 0,
          });
        },
      });
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const updateItem = createAsyncThunk(
  "menu/updateItem",
  async ({ body, onProgress, signal }: UpdateItemArgs, ThunkAPI) => {
    try {
      const formData = objectToFormData(body);

      const response = await api.post("/item/update", formData, {
        signal,
        onUploadProgress: (e: AxiosProgressEvent) => {
          const total = e.total ?? 0;
          const loaded = e.loaded;
          onProgress?.({
            loaded,
            total,
            percent: total > 0 ? Math.round((loaded / total) * 100) : 0,
          });
        },
      });
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const deleteItem = createAsyncThunk(
  "menu/deleteItem",
  async (id: string, ThunkAPI) => {
    try {
      const response = await api.delete(`/item/${id}`);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

/**
 * Translate one field's text from the menu's default language into one of its
 * other languages.
 *
 * The only call on this slice that sends JSON instead of multipart: there is no
 * file on the wire, and `objectToFormData` would turn the three strings into
 * form fields the backend does not read. Authenticated (it is the owner's own
 * content), so it goes through `handleError` like every other write here.
 *
 * Returns the whole envelope, so a caller reads `res.data?.text` after
 * `.unwrap()`.
 */
export const translateMenuText = createAsyncThunk(
  "menu/translateMenuText",
  async (body: MenuTranslateArgs, ThunkAPI) => {
    try {
      const response = await api.post("/menu/translate", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

/**
 * Translate the whole menu — its own name and description, every category and
 * item — into one language, in a single request.
 *
 * JSON like `/menu/translate`: there is no file on the wire. The pass is
 * capped server-side, so a large menu answers with `remaining > 0` and is
 * finished by calling again; the caller therefore loops while that flag is
 * above zero. Fulfilled carries the refreshed menu tree, so the slice stores
 * it and no refetch is needed.
 *
 * Returns the whole envelope, so a caller reads `res.data?.translated` /
 * `res.data?.remaining` after `.unwrap()`.
 */
export const translateMenu = createAsyncThunk(
  "menu/translateMenu",
  async (body: MenuTranslateMenuArgs, ThunkAPI) => {
    try {
      const response = await api.post("/menu/translate-menu", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);
