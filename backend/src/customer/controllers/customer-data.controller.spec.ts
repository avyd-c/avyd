/*
 * Route handlers are read as values below so their decorator metadata can be
 * inspected. They are never invoked.
 */
/* eslint-disable @typescript-eslint/unbound-method */
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { ThrottlerGuard } from '@nestjs/throttler';
import { randomUUID } from 'crypto';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { DataResult, MessageResult } from '../../common/response/result';
import { ResponseFactory } from '../../common/response/response.factory';
import { CustomerDataController } from './customer-data.controller';

const userId = randomUUID();
const ownerId = randomUUID();
const customerId = randomUUID();

/** `THROTTLER_LIMIT + name` in @nestjs/throttler v6. */
const LIMIT_METADATA = 'THROTTLER:LIMITdefault';
const TTL_METADATA = 'THROTTLER:TTLdefault';

function setup() {
  const customerDataService = {
    exportJson: jest.fn(),
    exportCsv: jest.fn(),
    getRetention: jest.fn(),
    updateRetention: jest.fn(),
    erase: jest.fn(),
  };
  const controller = new CustomerDataController(
    customerDataService as never,
    new ResponseFactory(),
  );
  return { controller, customerDataService };
}

function token(overrides: Record<string, unknown> = {}) {
  return { userId, ownerId, role: 'user', ...overrides } as never;
}

function reply() {
  return { header: jest.fn(), send: jest.fn() };
}

describe('CustomerDataController', () => {
  describe('tenant resolution', () => {
    it('uses the owner id when the token carries one', async () => {
      const ctx = setup();
      ctx.customerDataService.getRetention.mockResolvedValue({ policies: [] });

      await ctx.controller.getRetention(token());

      expect(ctx.customerDataService.getRetention).toHaveBeenCalledWith(
        ownerId,
      );
    });

    it('falls back to the actor id without an owner claim', async () => {
      const ctx = setup();
      ctx.customerDataService.getRetention.mockResolvedValue({ policies: [] });

      await ctx.controller.getRetention(token({ ownerId: undefined }));

      expect(ctx.customerDataService.getRetention).toHaveBeenCalledWith(userId);
    });
  });

  describe('GET /customer/data/retention', () => {
    it('returns both policies as plain data', async () => {
      const ctx = setup();
      const policies = [
        {
          category: 'assistant_conversations',
          retentionDays: 0,
          updatedAt: null,
        },
        {
          category: 'order_pii',
          retentionDays: 30,
          updatedAt: '2026-01-01T10:00:00.000Z',
        },
      ];
      ctx.customerDataService.getRetention.mockResolvedValue({ policies });

      const result = await ctx.controller.getRetention(token());

      expect(result).toBeInstanceOf(DataResult);
      expect(result).toMatchObject({ data: { policies } });
    });
  });

  describe('POST /customer/data/retention/update', () => {
    it('forwards tenant, actor and body, then answers with the key', async () => {
      const ctx = setup();
      const dto = {
        policies: [{ category: 'order_pii', retentionDays: 7 }],
      } as never;
      const data = { policies: [] };
      ctx.customerDataService.updateRetention.mockResolvedValue(data);

      const result = await ctx.controller.updateRetention(dto, token());

      expect(ctx.customerDataService.updateRetention).toHaveBeenCalledWith(
        ownerId,
        userId,
        dto,
      );
      expect(result).toBeInstanceOf(MessageResult);
      expect(result.messageKey).toBe('customer.retention_updated');
      expect(result.data).toBe(data);
    });
  });

  describe('GET /customer/data/export', () => {
    it('returns the JSON document under the exported key', async () => {
      const ctx = setup();
      const payload = { generatedAt: 'now', counts: {} };
      ctx.customerDataService.exportJson.mockResolvedValue(payload);

      const result = await ctx.controller.exportData(
        { formatOrDefault: 'json' } as never,
        token(),
        reply() as never,
      );

      expect(ctx.customerDataService.exportJson).toHaveBeenCalledWith(ownerId);
      expect(ctx.customerDataService.exportCsv).not.toHaveBeenCalled();
      expect(result).toBeInstanceOf(MessageResult);
      if (!(result instanceof MessageResult)) {
        throw new Error('expected a MessageResult');
      }
      expect(result.messageKey).toBe('customer.data_exported');
      expect(result.data).toBe(payload);
    });

    it('takes over the reply and sends the CSV', async () => {
      const ctx = setup();
      const csv = '\uFEFFcustomer_id\n';
      ctx.customerDataService.exportCsv.mockResolvedValue(csv);
      const res = reply();

      const result = await ctx.controller.exportData(
        { formatOrDefault: 'csv' } as never,
        token(),
        res as never,
      );

      expect(ctx.customerDataService.exportJson).not.toHaveBeenCalled();
      expect(res.header).toHaveBeenCalledWith(
        'Content-Type',
        'text/csv; charset=utf-8',
      );
      expect(res.header).toHaveBeenCalledWith(
        'Content-Disposition',
        'attachment; filename="customer-export.csv"',
      );
      expect(res.send).toHaveBeenCalledWith(csv);
      // The handler owns the socket; the returned result is what the
      // interceptor still maps (Fastify ignores that second send).
      expect(result).toBeInstanceOf(DataResult);
      expect(result).toMatchObject({ data: null });
    });

    it('propagates a failure without touching the socket', async () => {
      const ctx = setup();
      ctx.customerDataService.exportCsv.mockRejectedValue(
        new Error('database down'),
      );
      const res = reply();

      await expect(
        ctx.controller.exportData(
          { formatOrDefault: 'csv' } as never,
          token(),
          res as never,
        ),
      ).rejects.toThrow('database down');
      expect(res.header).not.toHaveBeenCalled();
      expect(res.send).not.toHaveBeenCalled();
    });
  });

  describe('POST /customer/data/erase', () => {
    it('forwards tenant and actor and answers the first erasure', async () => {
      const ctx = setup();
      const dto = { customerId, confirm: true } as never;
      ctx.customerDataService.erase.mockResolvedValue({
        customerId,
        alreadyErased: false,
      });

      const result = await ctx.controller.eraseData(dto, token());

      expect(ctx.customerDataService.erase).toHaveBeenCalledWith(
        ownerId,
        userId,
        dto,
      );
      expect(result).toBeInstanceOf(MessageResult);
      expect(result.messageKey).toBe('customer.data_erased');
    });

    it('answers a replay with the already-erased key', async () => {
      const ctx = setup();
      ctx.customerDataService.erase.mockResolvedValue({
        customerId,
        alreadyErased: true,
      });

      const result = await ctx.controller.eraseData(
        { customerId, confirm: true } as never,
        token(),
      );

      expect(result.messageKey).toBe('customer.data_already_erased');
    });
  });

  describe('guards and throttles', () => {
    const routes: Array<{ name: string; handler: object; limit: number }> = [
      {
        name: 'exportData',
        handler: CustomerDataController.prototype.exportData,
        limit: 5,
      },
      {
        name: 'getRetention',
        handler: CustomerDataController.prototype.getRetention,
        limit: 60,
      },
      {
        name: 'updateRetention',
        handler: CustomerDataController.prototype.updateRetention,
        limit: 30,
      },
      {
        name: 'eraseData',
        handler: CustomerDataController.prototype.eraseData,
        limit: 5,
      },
    ];

    it.each(routes)(
      '$name carries the guard trio and the $limit/min throttle pair',
      ({ handler, limit }) => {
        const guards = Reflect.getMetadata(GUARDS_METADATA, handler) as
          | unknown[]
          | undefined;

        // `@Throttle` alone enforces nothing under the global
        // `ThrottlerSkipGuard`; the route-level `ThrottlerGuard` applies it.
        expect(guards).toContain(JwtAuthGuard);
        expect(guards).toContain(RolesGuard);
        expect(guards).toContain(ThrottlerGuard);
        expect(Reflect.getMetadata('roles', handler) as unknown).toEqual([
          'user',
          'admin',
        ]);
        expect(Reflect.getMetadata(LIMIT_METADATA, handler) as unknown).toBe(
          limit,
        );
        expect(Reflect.getMetadata(TTL_METADATA, handler) as unknown).toBe(
          60000,
        );
      },
    );
  });
});
