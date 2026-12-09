import api from "@/libs/axios";
import { createAsyncThunk } from "@reduxjs/toolkit";
import { ErrorResponse, handleError } from "../handleError";
import {
  AdjustValues,
  ConsumeValues,
  CreateInventoryItemValues,
  ImportInventoryValues,
  SaleConsumeValues,
  StockInValues,
  UpdateInventoryItemValues,
  UpsertRecipeValues,
} from "@/features/inventory/schemas";

const stripEmpty = (obj: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(obj).filter(([, v]) => v !== "" && v !== undefined)
  );

// ---------------------------------------------------------------- inventory

export const createInventoryItem = createAsyncThunk(
  "inventory/createInventoryItem",
  async (body: CreateInventoryItemValues, ThunkAPI) => {
    try {
      const response = await api.post("/inventory/item/create", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const updateInventoryItem = createAsyncThunk(
  "inventory/updateInventoryItem",
  async (body: UpdateInventoryItemValues, ThunkAPI) => {
    try {
      const response = await api.post("/inventory/item/update", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const deleteInventoryItem = createAsyncThunk(
  "inventory/deleteInventoryItem",
  async (id: string, ThunkAPI) => {
    try {
      const response = await api.delete(`/inventory/item/${id}`);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export interface InventoryListParams {
  search?: string;
  lowStock?: boolean;
  includeInactive?: boolean;
  page?: number;
  limit?: number;
}

export const getInventoryItems = createAsyncThunk(
  "inventory/getInventoryItems",
  async (params: InventoryListParams, ThunkAPI) => {
    try {
      const response = await api.get("/inventory/items", { params });
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const getInventoryItem = createAsyncThunk(
  "inventory/getInventoryItem",
  async (id: string, ThunkAPI) => {
    try {
      const response = await api.get(`/inventory/item/${id}`);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const stockIn = createAsyncThunk(
  "inventory/stockIn",
  async (body: StockInValues, ThunkAPI) => {
    try {
      const response = await api.post("/inventory/stock-in", stripEmpty(body));
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const consumeStock = createAsyncThunk(
  "inventory/consumeStock",
  async (body: ConsumeValues, ThunkAPI) => {
    try {
      const response = await api.post("/inventory/consume", stripEmpty(body));
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const adjustStock = createAsyncThunk(
  "inventory/adjustStock",
  async (body: AdjustValues, ThunkAPI) => {
    try {
      const response = await api.post("/inventory/adjust", stripEmpty(body));
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export interface TransactionListParams {
  itemId?: string;
  type?: string;
  page?: number;
  limit?: number;
}

export const getInventoryTransactions = createAsyncThunk(
  "inventory/getInventoryTransactions",
  async (params: TransactionListParams, ThunkAPI) => {
    try {
      const response = await api.get("/inventory/transactions", { params });
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const getValuation = createAsyncThunk(
  "inventory/getValuation",
  async (_: void, ThunkAPI) => {
    try {
      const response = await api.get("/inventory/valuation");
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const getLowStock = createAsyncThunk(
  "inventory/getLowStock",
  async (_: void, ThunkAPI) => {
    try {
      const response = await api.get("/inventory/low-stock");
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const getExpiring = createAsyncThunk(
  "inventory/getExpiring",
  async (days: number | undefined, ThunkAPI) => {
    try {
      const response = await api.get("/inventory/expiring", {
        params: days ? { days } : {},
      });
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

// ------------------------------------------------------------------- recipe

export const upsertRecipe = createAsyncThunk(
  "inventory/upsertRecipe",
  async (body: UpsertRecipeValues, ThunkAPI) => {
    try {
      const response = await api.post("/recipe/upsert", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const getRecipe = createAsyncThunk(
  "inventory/getRecipe",
  async (menuItemId: string, ThunkAPI) => {
    try {
      const response = await api.get(`/recipe/menu-item/${menuItemId}`);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const getRecipeCost = createAsyncThunk(
  "inventory/getRecipeCost",
  async (
    { menuItemId, quantity }: { menuItemId: string; quantity?: number },
    ThunkAPI
  ) => {
    try {
      const response = await api.get(`/recipe/menu-item/${menuItemId}/cost`, {
        params: quantity ? { quantity } : {},
      });
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const getRecipeVersions = createAsyncThunk(
  "inventory/getRecipeVersions",
  async (menuItemId: string, ThunkAPI) => {
    try {
      const response = await api.get(
        `/recipe/menu-item/${menuItemId}/versions`
      );
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const consumeSale = createAsyncThunk(
  "inventory/consumeSale",
  async (body: SaleConsumeValues, ThunkAPI) => {
    try {
      const response = await api.post("/recipe/sale-consume", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const deleteRecipe = createAsyncThunk(
  "inventory/deleteRecipe",
  async (menuItemId: string, ThunkAPI) => {
    try {
      const response = await api.delete(`/recipe/menu-item/${menuItemId}`);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

// ------------------------------------------------------------------ import

export const importInventory = createAsyncThunk(
  "inventory/importInventory",
  async (body: ImportInventoryValues, ThunkAPI) => {
    try {
      const response = await api.post("/inventory/import", body);
      return response.data;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);

export const exportInventory = createAsyncThunk(
  "inventory/exportInventory",
  async (_: void, ThunkAPI) => {
    try {
      const response = await api.get("/inventory/export", {
        responseType: "blob",
      });
      return response.data as Blob;
    } catch (error) {
      return handleError(error as ErrorResponse, ThunkAPI);
    }
  }
);
