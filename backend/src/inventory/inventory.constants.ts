/**
 * Closed vocabularies of the inventory module.
 *
 * They used to live on the Mongoose schemas. The DTOs validate against them
 * and the Prisma schema stores the same literals, so keeping one const array
 * per vocabulary (never a TypeScript `enum`) is what both sides agree on.
 */

export const TRANSACTION_TYPES = [
  'STOCK_IN',
  'STOCK_OUT',
  'RECIPE_CONSUMPTION',
  'SALE_CONSUMPTION',
  'ADJUSTMENT',
  'WASTE',
  'RETURN',
  'TRANSFER',
] as const;
export type TransactionType = (typeof TRANSACTION_TYPES)[number];

export const TRANSACTION_DIRECTIONS = ['IN', 'OUT'] as const;
export type TransactionDirection = (typeof TRANSACTION_DIRECTIONS)[number];

/** What warehouse movement a proposal asks for. */
export const PROPOSAL_KINDS = ['STOCK_IN', 'CONSUME', 'ADJUSTMENT'] as const;
export type ProposalKind = (typeof PROPOSAL_KINDS)[number];

/** Lifecycle of a proposal. Corrections are new proposals, never edits. */
export const PROPOSAL_STATUSES = ['pending', 'approved', 'rejected'] as const;
export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number];

/** Sign of an ADJUSTMENT proposal. IN adds stock, OUT consumes via FIFO. */
export const ADJUSTMENT_DIRECTIONS = ['IN', 'OUT'] as const;
export type AdjustmentDirection = (typeof ADJUSTMENT_DIRECTIONS)[number];

/**
 * #204: purchase-order lifecycle, mirroring the Prisma `PurchaseOrderStatus`
 * enum. `draft` is the only editable state; a receipt moves an approved order
 * to `partially_received` and finally `received`; `cancelled` is terminal.
 */
export const PURCHASE_ORDER_STATUSES = [
  'draft',
  'approved',
  'partially_received',
  'received',
  'cancelled',
] as const;
export type PurchaseOrderStatus = (typeof PURCHASE_ORDER_STATUSES)[number];

/** Statuses a delivery may still be received against. */
export const RECEIVABLE_PURCHASE_ORDER_STATUSES = [
  'approved',
  'partially_received',
] as const;

/**
 * #204: physical stock-count lifecycle, mirroring the Prisma
 * `InventoryCountStatus` enum. `draft` is editable and countable, `counted`
 * awaits the owner's approval, and `approved` / `cancelled` are terminal.
 */
export const INVENTORY_COUNT_STATUSES = [
  'draft',
  'counted',
  'approved',
  'cancelled',
] as const;
export type InventoryCountStatus = (typeof INVENTORY_COUNT_STATUSES)[number];

/** Statuses a count may still be cancelled from. */
export const CANCELLABLE_COUNT_STATUSES = ['draft', 'counted'] as const;
