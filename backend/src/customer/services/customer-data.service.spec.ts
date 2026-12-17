import { BadRequestException, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { CustomerDataService } from './customer-data.service';

const ownerId = randomUUID();
const actorId = randomUUID();
const customerId = randomUUID();

const STORED_AT = new Date('2026-01-01T10:00:00.000Z');

function setup() {
  const customerDataRepository = {
    findRetentionPolicies: jest.fn().mockResolvedValue([]),
    upsertRetentionPolicy: jest.fn().mockResolvedValue(undefined),
    findExportCustomers: jest.fn().mockResolvedValue([]),
    findExportOrders: jest.fn().mockResolvedValue([]),
    findExportDebts: jest.fn().mockResolvedValue([]),
    findCustomerForErasure: jest.fn(),
    anonymizeCustomer: jest.fn().mockResolvedValue(1),
    anonymizeOrdersOfCustomer: jest.fn().mockResolvedValue(0),
    anonymizeDebtsOfCustomer: jest.fn().mockResolvedValue(0),
    anonymizeDispatchesOfCustomer: jest.fn().mockResolvedValue(0),
    countRetainedFinancial: jest
      .fn()
      .mockResolvedValue({ orders: 0, customerDebts: 0, orderItems: 0 }),
  };
  const auditService = {
    record: jest.fn().mockResolvedValue({ id: randomUUID() }),
  };
  const tx = {};
  const prisma = {
    $transaction: jest.fn((work: (client: unknown) => unknown) => work(tx)),
  };
  const service = new CustomerDataService(
    prisma as never,
    customerDataRepository as never,
    auditService as never,
  );
  return { service, prisma, customerDataRepository, auditService, tx };
}

function customerRow(overrides: Record<string, unknown> = {}) {
  return {
    id: customerId,
    userId: ownerId,
    name: 'علی',
    phone: '09123456789',
    email: 'ali@example.com',
    notes: 'یادداشت',
    preferences: { vip: true },
    marketingOptOut: true,
    deletedAt: null,
    createdAt: new Date('2026-01-01T10:00:00.000Z'),
    updatedAt: new Date('2026-01-02T10:00:00.000Z'),
    ...overrides,
  };
}

function orderRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'o1',
    userId: ownerId,
    orderNumber: 'A-1001',
    status: 'completed',
    type: 'dine_in',
    table: '4',
    customerId,
    customerName: 'علی',
    customerPhone: '09123456789',
    notes: '',
    subtotal: 250000,
    discount: 0,
    total: 250000,
    paymentMethod: 'cash',
    createdAt: new Date('2026-01-02T10:00:00.000Z'),
    items: [
      {
        nameSnapshot: 'برگر',
        unitPriceSnapshot: 125000,
        qty: 2,
        lineTotal: 250000,
      },
    ],
    ...overrides,
  };
}

function debtRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'd1',
    userId: ownerId,
    orderId: 'o1',
    customerId,
    customerPhone: '09123456789',
    total: 250000,
    paid: 50000,
    createdAt: new Date('2026-01-02T10:00:00.000Z'),
    order: { orderNumber: 'A-1001' },
    ...overrides,
  };
}

function policy(
  category: 'assistant_conversations' | 'order_pii',
  retentionDays: number,
) {
  return { category, retentionDays, updatedAt: STORED_AT };
}

describe('CustomerDataService', () => {
  describe('getRetention', () => {
    it('returns both categories in catalogue order with defaults', async () => {
      const ctx = setup();
      ctx.customerDataRepository.findRetentionPolicies.mockResolvedValue([
        policy('order_pii', 30),
      ]);

      const result = await ctx.service.getRetention(ownerId);

      expect(
        ctx.customerDataRepository.findRetentionPolicies,
      ).toHaveBeenCalledWith(ownerId);
      expect(result.policies).toEqual([
        {
          category: 'assistant_conversations',
          retentionDays: 0,
          updatedAt: null,
        },
        {
          category: 'order_pii',
          retentionDays: 30,
          updatedAt: STORED_AT.toISOString(),
        },
      ]);
    });

    it('ignores a stored category the API no longer knows', async () => {
      const ctx = setup();
      ctx.customerDataRepository.findRetentionPolicies.mockResolvedValue([
        { category: 'legacy', retentionDays: 90, updatedAt: STORED_AT },
      ] as never);

      const result = await ctx.service.getRetention(ownerId);

      expect(result.policies.map((row) => row.category)).toEqual([
        'assistant_conversations',
        'order_pii',
      ]);
    });
  });

  describe('updateRetention', () => {
    it('upserts the sent category and audits from → to', async () => {
      const ctx = setup();
      ctx.customerDataRepository.findRetentionPolicies
        .mockResolvedValueOnce([policy('order_pii', 30)])
        .mockResolvedValueOnce([policy('order_pii', 7)]);
      const dto = {
        policies: [{ category: 'order_pii', retentionDays: 7 }],
      } as never;

      const result = await ctx.service.updateRetention(ownerId, actorId, dto);

      expect(
        ctx.customerDataRepository.upsertRetentionPolicy,
      ).toHaveBeenCalledWith(ownerId, 'order_pii', 7, ctx.tx);
      expect(ctx.auditService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          actorId,
          ownerId,
          action: 'customer.retention_updated',
          targetType: 'user',
          targetId: ownerId,
          details: {
            policies: [{ category: 'order_pii', from: 30, to: 7 }],
          },
        }),
        ctx.tx,
      );
      expect(result.policies).toEqual([
        {
          category: 'assistant_conversations',
          retentionDays: 0,
          updatedAt: null,
        },
        {
          category: 'order_pii',
          retentionDays: 7,
          updatedAt: STORED_AT.toISOString(),
        },
      ]);
    });

    it('keeps an unsent category at its stored value', async () => {
      const ctx = setup();
      ctx.customerDataRepository.findRetentionPolicies
        .mockResolvedValueOnce([
          policy('assistant_conversations', 5),
          policy('order_pii', 30),
        ])
        .mockResolvedValueOnce([
          policy('assistant_conversations', 5),
          policy('order_pii', 7),
        ]);
      const dto = {
        policies: [{ category: 'order_pii', retentionDays: 7 }],
      } as never;

      const result = await ctx.service.updateRetention(ownerId, actorId, dto);

      // Only the sent category is written; the other row is left alone.
      expect(
        ctx.customerDataRepository.upsertRetentionPolicy,
      ).toHaveBeenCalledTimes(1);
      expect(result.policies[0]).toMatchObject({
        category: 'assistant_conversations',
        retentionDays: 5,
      });
    });

    it('rejects a duplicate category before any write', async () => {
      const ctx = setup();
      const dto = {
        policies: [
          { category: 'order_pii', retentionDays: 7 },
          { category: 'order_pii', retentionDays: 30 },
        ],
      } as never;

      const failure = ctx.service.updateRetention(ownerId, actorId, dto);

      await expect(failure).rejects.toBeInstanceOf(BadRequestException);
      await expect(failure).rejects.toThrow(
        'customer.retention_category_duplicate',
      );
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
      expect(
        ctx.customerDataRepository.upsertRetentionPolicy,
      ).not.toHaveBeenCalled();
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('reports a first-time category as from 0', async () => {
      const ctx = setup();
      ctx.customerDataRepository.findRetentionPolicies
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([policy('order_pii', 30)]);
      const dto = {
        policies: [{ category: 'order_pii', retentionDays: 30 }],
      } as never;

      await ctx.service.updateRetention(ownerId, actorId, dto);

      expect(ctx.auditService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          details: {
            policies: [{ category: 'order_pii', from: 0, to: 30 }],
          },
        }),
        ctx.tx,
      );
    });

    it('propagates an audit failure out of the transaction', async () => {
      const ctx = setup();
      ctx.auditService.record.mockRejectedValue(new Error('audit down'));
      const dto = {
        policies: [{ category: 'order_pii', retentionDays: 7 }],
      } as never;

      // The real $transaction rolls the upserts back when the callback
      // rejects; the mock only proves the failure is not swallowed.
      await expect(
        ctx.service.updateRetention(ownerId, actorId, dto),
      ).rejects.toThrow('audit down');
    });
  });

  describe('exportJson', () => {
    it('exports the tenant rows with counts and ISO dates', async () => {
      const ctx = setup();
      ctx.customerDataRepository.findExportCustomers.mockResolvedValue([
        customerRow(),
      ]);
      ctx.customerDataRepository.findExportOrders.mockResolvedValue([
        orderRow(),
      ]);
      ctx.customerDataRepository.findExportDebts.mockResolvedValue([debtRow()]);

      const result = await ctx.service.exportJson(ownerId);

      expect(
        ctx.customerDataRepository.findExportCustomers,
      ).toHaveBeenCalledWith(ownerId);
      expect(ctx.customerDataRepository.findExportOrders).toHaveBeenCalledWith(
        ownerId,
      );
      expect(ctx.customerDataRepository.findExportDebts).toHaveBeenCalledWith(
        ownerId,
      );
      expect(result.counts).toEqual({ customers: 1, orders: 1, debts: 1 });
      expect(result.customers[0]).toEqual({
        id: customerId,
        name: 'علی',
        phone: '09123456789',
        email: 'ali@example.com',
        notes: 'یادداشت',
        preferences: { vip: true },
        marketingOptOut: true,
        createdAt: '2026-01-01T10:00:00.000Z',
        updatedAt: '2026-01-02T10:00:00.000Z',
      });
      expect(result.orders[0]).toMatchObject({
        orderNumber: 'A-1001',
        customerId,
        paymentMethod: 'cash',
        createdAt: '2026-01-02T10:00:00.000Z',
        items: [
          {
            nameSnapshot: 'برگر',
            unitPriceSnapshot: 125000,
            qty: 2,
            lineTotal: 250000,
          },
        ],
      });
      expect(result.debts[0]).toEqual({
        id: 'd1',
        orderId: 'o1',
        orderNumber: 'A-1001',
        customerId,
        customerPhone: '09123456789',
        total: 250000,
        paid: 50000,
        createdAt: '2026-01-02T10:00:00.000Z',
      });
      expect(typeof result.generatedAt).toBe('string');
    });

    it('keeps a nullable payment method and no items as stored', async () => {
      const ctx = setup();
      ctx.customerDataRepository.findExportOrders.mockResolvedValue([
        orderRow({ paymentMethod: null, items: [] }),
      ]);

      const result = await ctx.service.exportJson(ownerId);

      expect(result.orders[0].paymentMethod).toBeNull();
      expect(result.orders[0].items).toEqual([]);
    });
  });

  describe('exportCsv', () => {
    it('projects the tenant rows into the BOM-prefixed CSV', async () => {
      const ctx = setup();
      ctx.customerDataRepository.findExportCustomers.mockResolvedValue([
        customerRow(),
      ]);
      ctx.customerDataRepository.findExportOrders.mockResolvedValue([
        orderRow(),
      ]);
      ctx.customerDataRepository.findExportDebts.mockResolvedValue([debtRow()]);

      const csv = await ctx.service.exportCsv(ownerId);

      expect(csv.startsWith('\uFEFFcustomer_id,')).toBe(true);
      expect(csv).toContain(
        `${customerId},علی,09123456789,یادداشت,A-1001,completed,2026-01-02T10:00:00.000Z,250000,250000,50000`,
      );
    });
  });

  describe('erase', () => {
    it('anonymizes customer, orders and debts in one transaction', async () => {
      const ctx = setup();
      ctx.customerDataRepository.findCustomerForErasure.mockResolvedValue(
        customerRow(),
      );
      ctx.customerDataRepository.countRetainedFinancial.mockResolvedValue({
        orders: 2,
        customerDebts: 1,
        orderItems: 3,
      });
      ctx.customerDataRepository.anonymizeOrdersOfCustomer.mockResolvedValue(2);
      ctx.customerDataRepository.anonymizeDebtsOfCustomer.mockResolvedValue(1);

      const result = await ctx.service.erase(ownerId, actorId, {
        customerId,
        confirm: true,
      } as never);

      expect(
        ctx.customerDataRepository.findCustomerForErasure,
      ).toHaveBeenCalledWith(ownerId, customerId, ctx.tx);
      expect(ctx.customerDataRepository.anonymizeCustomer).toHaveBeenCalledWith(
        ownerId,
        customerId,
        expect.any(Date),
        ctx.tx,
      );
      expect(
        ctx.customerDataRepository.anonymizeOrdersOfCustomer,
      ).toHaveBeenCalledWith(ownerId, customerId, '09123456789', ctx.tx);
      expect(
        ctx.customerDataRepository.anonymizeDebtsOfCustomer,
      ).toHaveBeenCalledWith(ownerId, customerId, '09123456789', ctx.tx);
      // #209: campaign dispatch recipients are tombstoned in the same tx.
      expect(
        ctx.customerDataRepository.anonymizeDispatchesOfCustomer,
      ).toHaveBeenCalledWith(ownerId, customerId, ctx.tx);
      expect(result).toMatchObject({
        customerId,
        alreadyErased: false,
        anonymized: { customers: 1, orders: 2, debts: 1 },
        retainedFinancial: { orders: 2, customerDebts: 1, orderItems: 3 },
      });
      expect(result.auditLogId).toEqual(expect.any(String));
      expect(result.erasedAt).not.toBeNull();
    });

    it('audits the erasure inside the same transaction', async () => {
      const ctx = setup();
      ctx.customerDataRepository.findCustomerForErasure.mockResolvedValue(
        customerRow(),
      );
      ctx.customerDataRepository.countRetainedFinancial.mockResolvedValue({
        orders: 2,
        customerDebts: 1,
        orderItems: 3,
      });

      await ctx.service.erase(ownerId, actorId, {
        customerId,
        confirm: true,
        reason: '  درخواست مشتری  ',
      } as never);

      expect(ctx.auditService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          actorId,
          ownerId,
          action: 'customer.data_erased',
          targetType: 'customer',
          targetId: customerId,
          source: 'manual',
          details: {
            anonymized: { customers: 1, orders: 0, debts: 0 },
            retainedFinancial: { orders: 2, customerDebts: 1, orderItems: 3 },
            reason: '  درخواست مشتری  ',
          },
        }),
        ctx.tx,
      );
    });

    it('omits the reason key when no reason was sent', async () => {
      const ctx = setup();
      ctx.customerDataRepository.findCustomerForErasure.mockResolvedValue(
        customerRow(),
      );

      await ctx.service.erase(ownerId, actorId, {
        customerId,
        confirm: true,
      } as never);

      const auditCalls = ctx.auditService.record.mock.calls as unknown as [
        [{ details: Record<string, unknown> }],
      ];
      const auditEntry = auditCalls[0][0];
      expect(auditEntry.details).not.toHaveProperty('reason');
    });

    it('answers a replay from the phone tombstone and writes nothing', async () => {
      const ctx = setup();
      const erasedAt = new Date('2026-02-01T10:00:00.000Z');
      ctx.customerDataRepository.findCustomerForErasure.mockResolvedValue(
        customerRow({
          phone: `erased:${customerId}`,
          deletedAt: erasedAt,
        }),
      );
      ctx.customerDataRepository.countRetainedFinancial.mockResolvedValue({
        orders: 2,
        customerDebts: 1,
        orderItems: 3,
      });

      const result = await ctx.service.erase(ownerId, actorId, {
        customerId,
        confirm: true,
      } as never);

      expect(result).toEqual({
        customerId,
        erasedAt: erasedAt.toISOString(),
        alreadyErased: true,
        anonymized: { customers: 0, orders: 0, debts: 0 },
        retainedFinancial: { orders: 2, customerDebts: 1, orderItems: 3 },
        auditLogId: null,
      });
      expect(
        ctx.customerDataRepository.anonymizeCustomer,
      ).not.toHaveBeenCalled();
      expect(
        ctx.customerDataRepository.anonymizeOrdersOfCustomer,
      ).not.toHaveBeenCalled();
      expect(
        ctx.customerDataRepository.anonymizeDebtsOfCustomer,
      ).not.toHaveBeenCalled();
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('answers a concurrent erase as a replay instead of auditing twice', async () => {
      const ctx = setup();
      const erasedAt = new Date('2026-02-01T10:00:00.000Z');
      ctx.customerDataRepository.findCustomerForErasure
        // The loser's first read still sees the live row...
        .mockResolvedValueOnce(customerRow())
        // ...the winner commits before the guarded update, so the re-read is
        // the tombstone.
        .mockResolvedValueOnce(
          customerRow({
            phone: `erased:${customerId}`,
            deletedAt: erasedAt,
          }),
        );
      ctx.customerDataRepository.anonymizeCustomer.mockResolvedValue(0);
      ctx.customerDataRepository.countRetainedFinancial.mockResolvedValue({
        orders: 1,
        customerDebts: 1,
        orderItems: 2,
      });

      const result = await ctx.service.erase(ownerId, actorId, {
        customerId,
        confirm: true,
      } as never);

      expect(result).toEqual({
        customerId,
        erasedAt: erasedAt.toISOString(),
        alreadyErased: true,
        anonymized: { customers: 0, orders: 0, debts: 0 },
        retainedFinancial: { orders: 1, customerDebts: 1, orderItems: 2 },
        auditLogId: null,
      });
      expect(
        ctx.customerDataRepository.anonymizeOrdersOfCustomer,
      ).not.toHaveBeenCalled();
      expect(
        ctx.customerDataRepository.anonymizeDebtsOfCustomer,
      ).not.toHaveBeenCalled();
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('reports a foreign or missing customer as 404 and writes nothing', async () => {
      const ctx = setup();
      ctx.customerDataRepository.findCustomerForErasure.mockResolvedValue(null);

      const failure = ctx.service.erase(ownerId, actorId, {
        customerId,
        confirm: true,
      } as never);

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('customer.customer_not_found');
      expect(
        ctx.customerDataRepository.anonymizeCustomer,
      ).not.toHaveBeenCalled();
      expect(
        ctx.customerDataRepository.anonymizeOrdersOfCustomer,
      ).not.toHaveBeenCalled();
      expect(
        ctx.customerDataRepository.anonymizeDebtsOfCustomer,
      ).not.toHaveBeenCalled();
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('stops the transaction when the row vanished before the write', async () => {
      const ctx = setup();
      ctx.customerDataRepository.findCustomerForErasure.mockResolvedValue(
        customerRow(),
      );
      ctx.customerDataRepository.anonymizeCustomer.mockResolvedValue(0);

      const failure = ctx.service.erase(ownerId, actorId, {
        customerId,
        confirm: true,
      } as never);

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      expect(
        ctx.customerDataRepository.anonymizeOrdersOfCustomer,
      ).not.toHaveBeenCalled();
      expect(
        ctx.customerDataRepository.anonymizeDebtsOfCustomer,
      ).not.toHaveBeenCalled();
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('propagates an audit failure so the erasure rolls back', async () => {
      const ctx = setup();
      ctx.customerDataRepository.findCustomerForErasure.mockResolvedValue(
        customerRow(),
      );
      ctx.auditService.record.mockRejectedValue(new Error('audit down'));

      // The real $transaction rolls the writes back when the callback
      // rejects; the mock only proves the failure is not swallowed.
      await expect(
        ctx.service.erase(ownerId, actorId, {
          customerId,
          confirm: true,
        } as never),
      ).rejects.toThrow('audit down');
    });
  });
});
