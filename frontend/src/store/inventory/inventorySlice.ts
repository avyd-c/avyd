import { createSlice, SerializedError } from "@reduxjs/toolkit";
import {
  consumeSale,
  consumeStock,
  adjustStock,
  createInventoryItem,
  deleteInventoryItem,
  deleteRecipe,
  exportInventory,
  getExpiring,
  getInventoryItem,
  getInventoryItems,
  getInventoryTransactions,
  getLowStock,
  getRecipe,
  getRecipeCost,
  getRecipeVersions,
  getValuation,
  importInventory,
  stockIn,
  updateInventoryItem,
  upsertRecipe,
} from "./action";

export type InventoryItemType = {
  _id: string;
  name: string;
  unitType: "MASS" | "VOLUME" | "COUNT";
  baseUnit: "g" | "ml" | "pcs";
  currentStock: number;
  minStock: number;
  isActive: boolean;
  description: string;
  allowNegative: boolean;
};

export type StockBatchType = {
  _id: string;
  itemId: string;
  itemName?: string | null;
  batchNumber: string;
  initialQty: number;
  remainingQty: number;
  originalQty: number;
  originalUnit: string;
  unitCost: number;
  totalCost: number;
  receivedAt: string;
  expiryDate: string | null;
  notes: string;
  isDepleted: boolean;
  /** Owning item's base unit; only the expiring-alerts payload carries it. */
  itemBaseUnit?: string | null;
};

export type InventoryTransactionType = {
  _id: string;
  batchId: string | null;
  type: string;
  direction: "IN" | "OUT";
  qtyBase: number;
  baseUnit: string;
  originalQty: number;
  originalUnit: string;
  unitCost: number;
  totalCost: number;
  balanceAfter: number;
  groupId: string | null;
  referenceType: string;
  referenceId: string;
  itemNameSnapshot: string;
  notes: string;
  createdAt: string;
};

export type InventoryItemDetailType = {
  item: InventoryItemType;
  batches: StockBatchType[];
  transactions: InventoryTransactionType[];
  valuation: { totalQty: number; totalValue: number };
};

export type ValuationLineType = {
  itemId: string;
  name: string;
  baseUnit: string;
  qty: number;
  value: number;
  lowStock: boolean;
};

export type RecipeIngredientType = {
  inventoryItemId: string;
  qty: number;
  unit: string;
  qtyBase: number;
  notes: string;
};

export type RecipeType = {
  _id: string;
  menuItemId: string;
  currentVersion: number;
  ingredients: RecipeIngredientType[];
  isActive: boolean;
  notes: string;
};

export type RecipeCostLineType = {
  inventoryItemId: string;
  name: string;
  qtyBase: number;
  totalCost: number;
  feasible: boolean;
  availableQty: number;
};

export type RecipeVersionType = {
  _id: string;
  version: number;
  ingredients: RecipeIngredientType[];
  itemNamesSnapshot: string[];
  totalCostAtSave: number;
  superseded: boolean;
  createdAt: string;
};

export type ImportRowResult = {
  index: number;
  status: "created" | "updated" | "failed";
  itemId?: string;
  name?: string;
  reason?: string;
};

export type ImportSummary = {
  total: number;
  created: number;
  updated: number;
  failed: number;
};

export type ImportResultType = {
  summary: ImportSummary;
  results: ImportRowResult[];
};

export interface InventoryState {
  items: InventoryItemType[];
  itemsTotal: number;
  /** Request id of the latest items query; stale responses are ignored. */
  itemsRequestId: string | null;
  current: InventoryItemDetailType | null;
  transactions: InventoryTransactionType[];
  transactionsTotal: number;
  /** Request id of the latest ledger query; stale responses are ignored. */
  transactionsRequestId: string | null;
  valuation: { lines: ValuationLineType[]; totalValue: number } | null;
  lowStock: InventoryItemType[];
  expiring: StockBatchType[];
  recipe: { recipe: RecipeType; ingredients: RecipeCostLineType[] } | null;
  recipeCost: {
    version: number;
    quantity: number;
    lines: RecipeCostLineType[];
    totalCost: number;
  } | null;
  recipeVersions: RecipeVersionType[];
  importResult: ImportResultType | null;
  pending: boolean;
  error: SerializedError | null;
  /**
   * The raw rejection behind `error`. RTK's `SerializedError` keeps only
   * name/message/stack, so the envelope's `statusCode` (a 403, a plan limit)
   * survives only here.
   */
  lastError: unknown;
}

const initialState: InventoryState = {
  items: [],
  itemsTotal: 0,
  itemsRequestId: null,
  current: null,
  transactions: [],
  transactionsTotal: 0,
  transactionsRequestId: null,
  valuation: null,
  lowStock: [],
  expiring: [],
  recipe: null,
  recipeCost: null,
  recipeVersions: [],
  importResult: null,
  pending: false,
  error: null,
  lastError: null,
};

function setPending(state: InventoryState) {
  state.pending = true;
  state.error = null;
  state.lastError = null;
}

function setRejected(
  state: InventoryState,
  action: { error: SerializedError; payload?: unknown }
) {
  state.pending = false;
  state.error = action.error;
  state.lastError = action.payload ?? action.error;
}

function setDone(state: InventoryState) {
  state.pending = false;
  state.error = null;
  state.lastError = null;
}

const dataOf = (payload: unknown) =>
  (payload as { data?: unknown })?.data as never;

const metaOf = (payload: unknown) =>
  (payload as { meta?: { total: number } })?.meta;

const inventorySlice = createSlice({
  name: "inventory",
  initialState,
  reducers: {
    clearCurrent(state) {
      state.current = null;
      // The ledger tab reads the shared, paginated list; leaving another
      // item's movements behind would flash the wrong history.
      state.transactions = [];
      state.transactionsTotal = 0;
      state.transactionsRequestId = null;
      state.itemsRequestId = null;
    },
    clearRecipe(state) {
      state.recipe = null;
      state.recipeCost = null;
      state.recipeVersions = [];
    },
    clearImportResult(state) {
      state.importResult = null;
    },
  },
  extraReducers(builder) {
    const all = [
      createInventoryItem,
      updateInventoryItem,
      deleteInventoryItem,
      getInventoryItem,
      stockIn,
      consumeStock,
      adjustStock,
      getValuation,
      getLowStock,
      getExpiring,
      upsertRecipe,
      getRecipe,
      getRecipeCost,
      getRecipeVersions,
      consumeSale,
      deleteRecipe,
      importInventory,
      exportInventory,
    ];
    for (const thunk of all) {
      builder.addCase(thunk.pending, setPending);
      builder.addCase(thunk.rejected, (state, action) =>
        setRejected(state, action)
      );
    }

    builder.addCase(getInventoryItems.pending, (state, action) => {
      setPending(state);
      state.itemsRequestId = action.meta.requestId;
    });

    builder.addCase(getInventoryItems.rejected, (state, action) => {
      if (state.itemsRequestId !== action.meta.requestId) return;
      setRejected(state, action);
    });

    builder.addCase(getInventoryItems.fulfilled, (state, action) => {
      if (state.itemsRequestId !== action.meta.requestId) return;
      setDone(state);
      const data = dataOf(action.payload) as InventoryItemType[];
      const meta = metaOf(action.payload);
      state.items = data ?? [];
      state.itemsTotal = meta?.total ?? 0;
    });

    builder.addCase(getInventoryItem.fulfilled, (state, action) => {
      setDone(state);
      state.current = dataOf(action.payload) as InventoryItemDetailType;
    });

    builder.addCase(getInventoryTransactions.pending, (state, action) => {
      setPending(state);
      state.transactionsRequestId = action.meta.requestId;
    });

    builder.addCase(getInventoryTransactions.rejected, (state, action) => {
      if (state.transactionsRequestId !== action.meta.requestId) return;
      setRejected(state, action);
    });

    builder.addCase(getInventoryTransactions.fulfilled, (state, action) => {
      if (state.transactionsRequestId !== action.meta.requestId) return;
      setDone(state);
      const data = dataOf(action.payload) as InventoryTransactionType[];
      const meta = metaOf(action.payload);
      state.transactions = data ?? [];
      state.transactionsTotal = meta?.total ?? 0;
    });

    builder.addCase(getValuation.fulfilled, (state, action) => {
      setDone(state);
      state.valuation = dataOf(action.payload) as InventoryState["valuation"];
    });

    builder.addCase(getLowStock.fulfilled, (state, action) => {
      setDone(state);
      const data = dataOf(action.payload) as { items: InventoryItemType[] };
      state.lowStock = data?.items ?? [];
    });

    builder.addCase(getExpiring.fulfilled, (state, action) => {
      setDone(state);
      const data = dataOf(action.payload) as { batches: StockBatchType[] };
      state.expiring = data?.batches ?? [];
    });

    builder.addCase(getRecipe.fulfilled, (state, action) => {
      setDone(state);
      state.recipe = dataOf(action.payload) as InventoryState["recipe"];
    });

    builder.addCase(getRecipeCost.fulfilled, (state, action) => {
      setDone(state);
      state.recipeCost = dataOf(action.payload) as InventoryState["recipeCost"];
    });

    builder.addCase(getRecipeVersions.fulfilled, (state, action) => {
      setDone(state);
      const data = dataOf(action.payload) as {
        versions: RecipeVersionType[];
      };
      state.recipeVersions = data?.versions ?? [];
    });

    builder.addCase(importInventory.fulfilled, (state, action) => {
      setDone(state);
      state.importResult = dataOf(action.payload) as ImportResultType;
    });

    for (const thunk of [
      createInventoryItem,
      updateInventoryItem,
      deleteInventoryItem,
      stockIn,
      consumeStock,
      adjustStock,
      upsertRecipe,
      consumeSale,
      deleteRecipe,
      exportInventory,
    ]) {
      builder.addCase(thunk.fulfilled, (state) => setDone(state));
    }
  },
});

export const { clearCurrent, clearRecipe, clearImportResult } =
  inventorySlice.actions;
export default inventorySlice.reducer;
