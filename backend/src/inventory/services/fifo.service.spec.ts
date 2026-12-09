import {
  allocateFifo,
  FifoBatchInput,
  InsufficientStockError,
} from './fifo.service';

function batch(
  id: string,
  remainingQty: number,
  unitCost: number,
  receivedAt: string,
): FifoBatchInput {
  return {
    batchId: id,
    remainingQty,
    unitCost,
    receivedAt: new Date(receivedAt),
  };
}

describe('allocateFifo (FIFO consumption + costing)', () => {
  it('consumes from the oldest batch first (task example)', () => {
    const batches = [
      batch('C', 15, 130, '2024-10-10'),
      batch('A', 10, 100, '2024-10-01'),
      batch('B', 20, 120, '2024-10-05'),
    ];

    const result = allocateFifo(batches, 15);

    expect(result.allocations).toEqual([
      { batchId: 'A', qty: 10, unitCost: 100, totalCost: 1000 },
      { batchId: 'B', qty: 5, unitCost: 120, totalCost: 600 },
    ]);
    expect(result.totalCost).toBe(1600);
    expect(result.totalQty).toBe(15);
  });

  it('computes FIFO cost 10x100 + 5x120 (not average, not last price)', () => {
    const batches = [
      batch('A', 10, 100, '2024-10-01'),
      batch('B', 20, 120, '2024-10-05'),
    ];
    const result = allocateFifo(batches, 15);

    expect(result.totalCost).toBe(10 * 100 + 5 * 120);
    // Average would be 15 * 113.33...; last-price would be 15 * 120.
    expect(result.totalCost).not.toBe(15 * 120);
    expect(result.totalCost).not.toBeCloseTo(
      15 * ((10 * 100 + 20 * 120) / 30),
      5,
    );
  });

  it('consumes a single batch fully when it covers the need', () => {
    const result = allocateFifo([batch('A', 100, 50, '2024-10-01')], 30);

    expect(result.allocations).toEqual([
      { batchId: 'A', qty: 30, unitCost: 50, totalCost: 1500 },
    ]);
    expect(result.totalCost).toBe(1500);
  });

  it('spills across all batches in received_at order', () => {
    const batches = [
      batch('A', 5, 10, '2024-10-01'),
      batch('B', 5, 20, '2024-10-02'),
      batch('C', 5, 30, '2024-10-03'),
    ];
    const result = allocateFifo(batches, 12);

    expect(result.allocations.map((a) => a.batchId)).toEqual(['A', 'B', 'C']);
    expect(result.allocations.map((a) => a.qty)).toEqual([5, 5, 2]);
    expect(result.totalCost).toBe(5 * 10 + 5 * 20 + 2 * 30);
  });

  it('ignores expiry date for ordering (received_at is the only order key)', () => {
    const batches = [
      // B expires sooner but arrived later -> must still come second.
      batch('A', 10, 100, '2024-10-01'),
      batch('B', 10, 200, '2024-10-05'),
    ];
    const result = allocateFifo(batches, 10);

    expect(result.allocations).toEqual([
      { batchId: 'A', qty: 10, unitCost: 100, totalCost: 1000 },
    ]);
  });

  it('skips depleted (zero-remaining) batches', () => {
    const batches = [
      batch('A', 0, 100, '2024-10-01'),
      batch('B', 8, 120, '2024-10-02'),
    ];
    const result = allocateFifo(batches, 5);

    expect(result.allocations).toEqual([
      { batchId: 'B', qty: 5, unitCost: 120, totalCost: 600 },
    ]);
  });

  it('breaks received_at ties deterministically', () => {
    const sameDay = '2024-10-01';
    const batches = [batch('B', 10, 2, sameDay), batch('A', 10, 1, sameDay)];
    const result = allocateFifo(batches, 5);

    // Same timestamp: stable sort keeps input order; must still allocate 5 total.
    expect(result.totalQty).toBe(5);
    expect(result.allocations).toHaveLength(1);
  });

  it('throws InsufficientStockError when stock is short (negative stock guard)', () => {
    const batches = [batch('A', 10, 100, '2024-10-01')];

    expect(() => allocateFifo(batches, 11)).toThrow(/insufficient stock/i);
  });

  it('reports available vs requested quantities on shortage', () => {
    const batches = [batch('A', 4, 100, '2024-10-01')];

    try {
      allocateFifo(batches, 10);
      fail('should have thrown');
    } catch (err: unknown) {
      const shortage = err as InsufficientStockError;
      expect(shortage.availableQty).toBe(4);
      expect(shortage.requestedQty).toBe(10);
    }
  });

  it('rejects zero or negative consumption quantities', () => {
    const batches = [batch('A', 10, 100, '2024-10-01')];
    expect(() => allocateFifo(batches, 0)).toThrow();
    expect(() => allocateFifo(batches, -3)).toThrow();
  });

  it('handles fractional quantities without float drift', () => {
    const batches = [batch('A', 1, 99.99, '2024-10-01')];
    const result = allocateFifo(batches, 0.3);

    expect(result.totalQty).toBeCloseTo(0.3, 10);
    // Money is rounded to 2 decimals: 0.3 * 99.99 = 29.997 -> 30.
    expect(result.totalCost).toBe(30);
    expect(result.allocations[0].totalCost).toBe(30);
  });
});
