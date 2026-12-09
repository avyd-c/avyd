import { Injectable } from '@nestjs/common';

export interface FifoBatchInput {
  batchId: string;
  /** Remaining quantity in base units (g / ml / pcs). */
  remainingQty: number;
  /** Purchase price per base unit, snapshotted at stock-in time. */
  unitCost: number;
  /** Real arrival time — the ONLY ordering key (expiry never reorders). */
  receivedAt: Date;
}

export interface FifoAllocation {
  batchId: string;
  qty: number;
  unitCost: number;
  totalCost: number;
}

export interface FifoResult {
  allocations: FifoAllocation[];
  totalQty: number;
  totalCost: number;
}

export class InsufficientStockError extends Error {
  availableQty: number;
  requestedQty: number;

  constructor(availableQty: number, requestedQty: number) {
    super(
      `Insufficient stock: requested ${requestedQty}, available ${availableQty}`,
    );
    this.name = 'InsufficientStockError';
    this.availableQty = availableQty;
    this.requestedQty = requestedQty;
  }
}

const EPS = 1e-9;

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Pure FIFO allocator shared by every consumption path (recipe use,
 * manual stock-out, sale consumption, waste). Batches are consumed strictly
 * in `receivedAt` order — expiry dates never change the order.
 *
 * Costs come from the batches actually consumed (never average/last price).
 */
export function allocateFifo(
  batches: FifoBatchInput[],
  qty: number,
): FifoResult {
  if (!Number.isFinite(qty) || qty <= EPS) {
    throw new Error(
      `Consumption quantity must be greater than zero, got: ${qty}`,
    );
  }

  const ordered = [...batches]
    .filter((b) => b.remainingQty > EPS)
    .sort((a, b) => a.receivedAt.getTime() - b.receivedAt.getTime());

  const available = ordered.reduce((sum, b) => sum + b.remainingQty, 0);
  if (available + EPS < qty) {
    throw new InsufficientStockError(available, qty);
  }

  const allocations: FifoAllocation[] = [];
  let left = qty;

  for (const batch of ordered) {
    if (left <= EPS) break;
    const take = Math.min(batch.remainingQty, left);
    allocations.push({
      batchId: batch.batchId,
      qty: take,
      unitCost: batch.unitCost,
      totalCost: roundMoney(take * batch.unitCost),
    });
    left -= take;
  }

  return {
    allocations,
    totalQty: qty,
    totalCost: roundMoney(
      allocations.reduce((sum, a) => sum + a.qty * a.unitCost, 0),
    ),
  };
}

@Injectable()
export class FifoService {
  allocate = allocateFifo;
}
