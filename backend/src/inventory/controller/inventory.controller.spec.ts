/*
 * Route handlers are read as values below so their decorator metadata can be
 * inspected. They are never invoked.
 */
/* eslint-disable @typescript-eslint/unbound-method */
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { ThrottlerGuard } from '@nestjs/throttler';
import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';
import { RolesGuard } from 'src/auth/guards/roles.guard';
import { InventoryController } from './inventory.controller';

/** `THROTTLER_LIMIT + name` in @nestjs/throttler v6. */
const LIMIT_METADATA = 'THROTTLER:LIMITdefault';
const TTL_METADATA = 'THROTTLER:TTLdefault';

describe('InventoryController export (#113)', () => {
  function setup() {
    const inventoryService = { exportCsv: jest.fn() };
    const controller = new InventoryController(
      inventoryService as never,
      {} as never,
    );
    const res = { header: jest.fn(), send: jest.fn() };
    return { controller, inventoryService, res };
  }

  it('sends the streamed CSV with download headers', async () => {
    const { controller, inventoryService, res } = setup();
    const stream = {};
    inventoryService.exportCsv.mockResolvedValue({
      stream,
      filename: 'inventory-export.csv',
    });

    await controller.exportInventory(
      res as never,
      { userId: 'owner-1' } as never,
    );

    expect(inventoryService.exportCsv).toHaveBeenCalledWith('owner-1');
    expect(res.header).toHaveBeenCalledWith(
      'Content-Type',
      'text/csv; charset=utf-8',
    );
    expect(res.header).toHaveBeenCalledWith(
      'Content-Disposition',
      'attachment; filename="inventory-export.csv"',
    );
    expect(res.send).toHaveBeenCalledWith(stream);
  });

  it('propagates a service failure without touching the socket', async () => {
    const { controller, inventoryService, res } = setup();
    inventoryService.exportCsv.mockRejectedValue(new Error('database down'));

    await expect(
      controller.exportInventory(res as never, { userId: 'owner-1' } as never),
    ).rejects.toThrow('database down');
    expect(res.header).not.toHaveBeenCalled();
    expect(res.send).not.toHaveBeenCalled();
  });
});

describe('InventoryController import (#112)', () => {
  function setup() {
    const inventoryService = {
      exportCsv: jest.fn(),
      importMany: jest.fn(),
    };
    const results = {
      message: jest.fn((data: unknown, key: string) => ({
        data,
        message: key,
      })),
    };
    const controller = new InventoryController(
      inventoryService as never,
      results as never,
    );
    return { controller, inventoryService, results };
  }

  it('forwards userId and the envelope to importMany under the import_done key', async () => {
    const { controller, inventoryService, results } = setup();
    const dto = { items: [{ name: 'Flour', unit: 'kg' }] };
    const data = {
      summary: { total: 1, created: 1, updated: 0, failed: 0 },
      results: [{ index: 0, status: 'created', name: 'Flour' }],
    };
    inventoryService.importMany.mockResolvedValue(data);

    const out = await controller.importInventory(
      dto as never,
      { userId: 'owner-1' } as never,
    );

    expect(inventoryService.importMany).toHaveBeenCalledWith('owner-1', dto);
    expect(inventoryService.importMany).toHaveBeenCalledTimes(1);
    expect(results.message).toHaveBeenCalledWith(data, 'inventory.import_done');
    expect(out).toEqual({ data, message: 'inventory.import_done' });
  });

  it('propagates a service failure without wrapping it', async () => {
    const { controller, inventoryService, results } = setup();
    inventoryService.importMany.mockRejectedValue(new Error('database down'));

    await expect(
      controller.importInventory(
        { items: [] } as never,
        { userId: 'owner-1' } as never,
      ),
    ).rejects.toThrow('database down');
    expect(results.message).not.toHaveBeenCalled();
  });

  it('carries the write-guard trio and the 60/min throttle pair', () => {
    const handler = InventoryController.prototype.importInventory;
    const guards = Reflect.getMetadata(GUARDS_METADATA, handler) as
      | unknown[]
      | undefined;

    // `@Throttle` alone enforces nothing under the global `ThrottlerSkipGuard`;
    // the route-level `ThrottlerGuard` is what applies the 60/min bucket.
    expect(guards).toContain(JwtAuthGuard);
    expect(guards).toContain(RolesGuard);
    expect(guards).toContain(ThrottlerGuard);
    expect(Reflect.getMetadata('roles', handler) as unknown).toEqual([
      'user',
      'admin',
    ]);
    expect(Reflect.getMetadata(LIMIT_METADATA, handler) as unknown).toBe(60);
    expect(Reflect.getMetadata(TTL_METADATA, handler) as unknown).toBe(60000);
  });
});

describe('InventoryController read scoping for employees', () => {
  const employee = { userId: 'employee-1', ownerId: 'owner-1' };

  function setup() {
    const inventoryService = {
      listItems: jest.fn().mockResolvedValue({ items: [], total: 0 }),
      getItemDetail: jest.fn().mockResolvedValue({}),
      getTransactions: jest
        .fn()
        .mockResolvedValue({ transactions: [], total: 0 }),
      getValuation: jest.fn().mockResolvedValue({}),
      getLowStock: jest.fn().mockResolvedValue([]),
      getExpiring: jest.fn().mockResolvedValue([]),
      exportCsv: jest.fn().mockResolvedValue({ stream: {}, filename: 'x.csv' }),
    };
    const results = {
      paginated: jest.fn((data: unknown) => data),
      data: jest.fn((data: unknown) => data),
    };
    const controller = new InventoryController(
      inventoryService as never,
      results as never,
    );
    const res = { header: jest.fn(), send: jest.fn() };
    return { controller, inventoryService, res };
  }

  it('scopes every read to the employer, never the employee id', async () => {
    const ctx = setup();
    const query = { pageNumber: 1, pageSize: 20, daysOrDefault: 30 };

    await ctx.controller.listItems(query as never, employee as never);
    await ctx.controller.getItem('item-1', employee as never);
    await ctx.controller.getTransactions(query as never, employee as never);
    await ctx.controller.getValuation(employee as never);
    await ctx.controller.getLowStock(employee as never);
    await ctx.controller.getExpiring(query as never, employee as never);
    await ctx.controller.exportInventory(ctx.res as never, employee as never);

    expect(ctx.inventoryService.listItems).toHaveBeenCalledWith(
      'owner-1',
      query,
    );
    expect(ctx.inventoryService.getItemDetail).toHaveBeenCalledWith(
      'owner-1',
      'item-1',
    );
    expect(ctx.inventoryService.getTransactions).toHaveBeenCalledWith(
      'owner-1',
      query,
    );
    expect(ctx.inventoryService.getValuation).toHaveBeenCalledWith('owner-1');
    expect(ctx.inventoryService.getLowStock).toHaveBeenCalledWith('owner-1');
    expect(ctx.inventoryService.getExpiring).toHaveBeenCalledWith(
      'owner-1',
      30,
    );
    expect(ctx.inventoryService.exportCsv).toHaveBeenCalledWith('owner-1');
    for (const read of Object.values(ctx.inventoryService)) {
      expect(read).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(read.mock.calls)).not.toContain('employee-1');
    }
  });

  it('falls back to userId when ownerId is absent', async () => {
    const ctx = setup();
    const owner = { userId: 'owner-2' };

    await ctx.controller.listItems({} as never, owner as never);
    await ctx.controller.getValuation(owner as never);

    expect(ctx.inventoryService.listItems).toHaveBeenCalledWith('owner-2', {});
    expect(ctx.inventoryService.getValuation).toHaveBeenCalledWith('owner-2');
  });
});
