import { BadRequestException, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { CashRegisterService } from './cash-register.service';

/**
 * Typed matcher helpers. `expect.any`/`expect.objectContaining` are typed
 * `any`, and assigning that into an expected object trips the strict
 * `no-unsafe-assignment` rule. The matcher itself is unchanged; only the
 * static type is `unknown`, which is what the comparison actually accepts.
 */
const objectContaining = (expected: object): unknown =>
  expect.objectContaining(expected);

const ownerId = randomUUID();
const registerId = randomUUID();

function registerRow(overrides: Record<string, unknown> = {}) {
  return {
    id: registerId,
    ownerId,
    name: 'صندوق ۲',
    location: null,
    isActive: true,
    createdAt: new Date('2026-10-01T08:00:00.000Z'),
    updatedAt: new Date('2026-10-02T08:00:00.000Z'),
    ...overrides,
  } as Record<string, unknown>;
}

function setup() {
  const prisma = {
    cashRegister: {
      create: jest.fn(),
      findMany: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
      deleteMany: jest.fn(),
    },
    shift: { findMany: jest.fn(), findFirst: jest.fn(), aggregate: jest.fn() },
    order: { findMany: jest.fn(), groupBy: jest.fn() },
  };
  const planLimits = { assertCanCreate: jest.fn() };
  const service = new CashRegisterService(prisma as never, planLimits as never);
  return { service, prisma, planLimits };
}

/** First recorded argument of a mock call, typed only where it is used. */
function callArg(mock: jest.Mock, index = 0): Record<string, unknown> {
  return (mock.mock.calls[index] as unknown[])[0] as Record<string, unknown>;
}

describe('CashRegisterService', () => {
  describe('report (#149)', () => {
    it('groups non-cancelled orders by payment method and sums closed shifts in the database', async () => {
      const ctx = setup();
      ctx.prisma.cashRegister.findFirst.mockResolvedValue(registerRow());
      ctx.prisma.order.groupBy.mockResolvedValue([
        { paymentMethod: 'cash', _sum: { total: 100 }, _count: { _all: 1 } },
        { paymentMethod: 'card', _sum: { total: 50 }, _count: { _all: 1 } },
        { paymentMethod: 'credit', _sum: { total: 30 }, _count: { _all: 1 } },
        // legacy order without method -> unknown
        { paymentMethod: null, _sum: { total: 20 }, _count: { _all: 1 } },
      ]);
      ctx.prisma.shift.aggregate.mockResolvedValue({
        _sum: {
          openingCash: 10,
          closingCash: 120,
          expectedCash: 110,
          discrepancy: 10,
        },
        _count: 1,
      });

      const res = await ctx.service.report(ownerId, registerId, {});

      expect(ctx.prisma.order.groupBy).toHaveBeenCalledWith(
        objectContaining({
          by: ['paymentMethod'],
          where: objectContaining({
            userId: ownerId,
            cashRegisterId: registerId,
            status: { not: 'cancelled' },
          }),
          _sum: { total: true },
          _count: { _all: true },
        }),
      );
      expect(ctx.prisma.order.findMany).not.toHaveBeenCalled();
      expect(ctx.prisma.shift.findMany).not.toHaveBeenCalled();
      expect(ctx.prisma.shift.aggregate).toHaveBeenCalledWith(
        objectContaining({
          where: objectContaining({
            ownerId,
            cashRegisterId: registerId,
            status: 'closed',
          }),
          _sum: {
            openingCash: true,
            closingCash: true,
            expectedCash: true,
            discrepancy: true,
          },
          _count: true,
        }),
      );
      expect(res.orders.total).toBe(200);
      expect(res.orders.count).toBe(4);
      expect(res.orders.byMethod.cash).toEqual({ orders: 1, total: 100 });
      expect(res.orders.byMethod.unknown).toEqual({ orders: 1, total: 20 });
      expect(res.shifts.sessions).toBe(1);
      expect(res.shifts.discrepancy).toBe(10);
      expect(res.cashRegister.name).toBe('صندوق ۲');
    });

    it('aggregates an old register history without loading order or shift rows', async () => {
      const ctx = setup();
      ctx.prisma.cashRegister.findFirst.mockResolvedValue(registerRow());
      // An old register: thousands of orders and shifts, but PostgreSQL only
      // returns one row per payment method and one aggregate row.
      ctx.prisma.order.groupBy.mockResolvedValue([
        {
          paymentMethod: 'cash',
          _sum: { total: 900000 },
          _count: { _all: 3000 },
        },
        {
          paymentMethod: 'card',
          _sum: { total: 450000 },
          _count: { _all: 1500 },
        },
      ]);
      ctx.prisma.shift.aggregate.mockResolvedValue({
        _sum: {
          openingCash: 50000,
          closingCash: 1350000,
          expectedCash: 1300000,
          discrepancy: 5000,
        },
        _count: 40,
      });

      const res = await ctx.service.report(ownerId, registerId, {});

      expect(ctx.prisma.order.groupBy).toHaveBeenCalledTimes(1);
      expect(ctx.prisma.shift.aggregate).toHaveBeenCalledTimes(1);
      expect(ctx.prisma.order.findMany).not.toHaveBeenCalled();
      expect(ctx.prisma.shift.findMany).not.toHaveBeenCalled();
      expect(res.orders.count).toBe(4500);
      expect(res.orders.total).toBe(1350000);
      expect(res.orders.byMethod.cash).toEqual({
        orders: 3000,
        total: 900000,
      });
      expect(res.orders.byMethod.card).toEqual({ orders: 1500, total: 450000 });
      expect(res.shifts.sessions).toBe(40);
      expect(res.shifts.closingCash).toBe(1350000);
    });

    it('folds a null or unexpected payment method into the unknown bucket', async () => {
      const ctx = setup();
      ctx.prisma.cashRegister.findFirst.mockResolvedValue(registerRow());
      ctx.prisma.order.groupBy.mockResolvedValue([
        { paymentMethod: null, _sum: { total: 20 }, _count: { _all: 1 } },
        // A legacy value outside the current enum keeps the old fallback.
        { paymentMethod: 'online', _sum: { total: 5 }, _count: { _all: 2 } },
        { paymentMethod: 'cash', _sum: { total: 100 }, _count: { _all: 1 } },
      ]);
      ctx.prisma.shift.aggregate.mockResolvedValue({
        _sum: {
          openingCash: 0,
          closingCash: 0,
          expectedCash: 0,
          discrepancy: 0,
        },
        _count: 0,
      });

      const res = await ctx.service.report(ownerId, registerId, {});

      expect(res.orders.byMethod.unknown).toEqual({ orders: 3, total: 25 });
      expect(res.orders.byMethod.cash).toEqual({ orders: 1, total: 100 });
      expect(res.orders.count).toBe(4);
      expect(res.orders.total).toBe(125);
    });

    it('reports zeros for a register with no orders and no closed shifts', async () => {
      const ctx = setup();
      ctx.prisma.cashRegister.findFirst.mockResolvedValue(registerRow());
      ctx.prisma.order.groupBy.mockResolvedValue([]);
      ctx.prisma.shift.aggregate.mockResolvedValue({
        _sum: {
          openingCash: null,
          closingCash: null,
          expectedCash: null,
          discrepancy: null,
        },
        _count: 0,
      });

      const res = await ctx.service.report(ownerId, registerId, {});

      expect(res.orders).toEqual({
        count: 0,
        total: 0,
        byMethod: {
          cash: { orders: 0, total: 0 },
          card: { orders: 0, total: 0 },
          credit: { orders: 0, total: 0 },
          unknown: { orders: 0, total: 0 },
        },
      });
      expect(res.shifts).toEqual({
        sessions: 0,
        openingCash: 0,
        closingCash: 0,
        expectedCash: 0,
        discrepancy: 0,
      });
    });

    it('treats a null shift sum (no closing cash recorded) as zero', async () => {
      const ctx = setup();
      ctx.prisma.cashRegister.findFirst.mockResolvedValue(registerRow());
      ctx.prisma.order.groupBy.mockResolvedValue([]);
      ctx.prisma.shift.aggregate.mockResolvedValue({
        // closingCash is nullable: every shift may still be missing it.
        _sum: {
          openingCash: 100,
          closingCash: null,
          expectedCash: 150,
          discrepancy: 5,
        },
        _count: 2,
      });

      const res = await ctx.service.report(ownerId, registerId, {});

      expect(res.shifts).toEqual({
        sessions: 2,
        openingCash: 100,
        closingCash: 0,
        expectedCash: 150,
        discrepancy: 5,
      });
    });

    it('applies the from/to window to both orders and shifts', async () => {
      const ctx = setup();
      ctx.prisma.cashRegister.findFirst.mockResolvedValue(registerRow());
      ctx.prisma.order.groupBy.mockResolvedValue([]);
      ctx.prisma.shift.aggregate.mockResolvedValue({
        _sum: {
          openingCash: null,
          closingCash: null,
          expectedCash: null,
          discrepancy: null,
        },
        _count: 0,
      });

      await ctx.service.report(ownerId, registerId, {
        from: '2026-09-01',
        to: '2026-09-30',
      });

      const orderArgs = callArg(ctx.prisma.order.groupBy);
      const orderWindow = orderArgs.where as {
        createdAt: { gte: Date; lte: Date };
      };
      expect(orderWindow.createdAt.gte).toEqual(
        new Date(2026, 8, 1, 0, 0, 0, 0),
      );
      expect(orderWindow.createdAt.lte).toEqual(
        new Date(2026, 8, 30, 23, 59, 59, 999),
      );
      const shiftArgs = callArg(ctx.prisma.shift.aggregate);
      const shiftWindow = shiftArgs.where as {
        clockInAt: { gte: Date; lte: Date };
      };
      expect(shiftWindow.clockInAt.gte).toEqual(
        new Date(2026, 8, 1, 0, 0, 0, 0),
      );
      expect(shiftWindow.clockInAt.lte).toEqual(
        new Date(2026, 8, 30, 23, 59, 59, 999),
      );
    });

    it('includes the whole final local day when only to is a bare date', async () => {
      const ctx = setup();
      ctx.prisma.cashRegister.findFirst.mockResolvedValue(registerRow());
      ctx.prisma.order.groupBy.mockResolvedValue([]);
      ctx.prisma.shift.aggregate.mockResolvedValue({
        _sum: {
          openingCash: null,
          closingCash: null,
          expectedCash: null,
          discrepancy: null,
        },
        _count: 0,
      });

      await ctx.service.report(ownerId, registerId, { to: '2026-09-30' });

      const orderWindow = callArg(ctx.prisma.order.groupBy).where as {
        createdAt: { lte: Date };
      };
      expect(orderWindow.createdAt.lte).toEqual(
        new Date(2026, 8, 30, 23, 59, 59, 999),
      );
      const shiftWindow = callArg(ctx.prisma.shift.aggregate).where as {
        clockInAt: { lte: Date };
      };
      expect(shiftWindow.clockInAt.lte).toEqual(
        new Date(2026, 8, 30, 23, 59, 59, 999),
      );
    });

    it('reports a foreign register as not found and reads nothing else', async () => {
      const ctx = setup();
      ctx.prisma.cashRegister.findFirst.mockResolvedValue(null);

      const err = await ctx.service
        .report(ownerId, registerId, {})
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(NotFoundException);
      expect((err as NotFoundException).message).toBe(
        'cash_register.not_found',
      );
      expect(ctx.prisma.order.findMany).not.toHaveBeenCalled();
      expect(ctx.prisma.shift.findMany).not.toHaveBeenCalled();
      expect(ctx.prisma.order.groupBy).not.toHaveBeenCalled();
      expect(ctx.prisma.shift.aggregate).not.toHaveBeenCalled();
    });

    it('treats a malformed register id as not found without querying PostgreSQL', async () => {
      const ctx = setup();

      const err = await ctx.service
        .report(ownerId, 'not-a-uuid', {})
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(NotFoundException);
      expect(ctx.prisma.cashRegister.findFirst).not.toHaveBeenCalled();
      expect(ctx.prisma.order.findMany).not.toHaveBeenCalled();
      expect(ctx.prisma.order.groupBy).not.toHaveBeenCalled();
    });
  });

  describe('create', () => {
    it('checks the plan limit and creates an active register owned by the caller', async () => {
      const ctx = setup();
      ctx.prisma.cashRegister.create.mockResolvedValue(registerRow());

      const res = await ctx.service.create(ownerId, {
        name: 'صندوق ۲',
      } as never);

      expect(ctx.planLimits.assertCanCreate).toHaveBeenCalledWith(
        ownerId,
        'cashRegisters',
      );
      expect(ctx.prisma.cashRegister.create).toHaveBeenCalledWith({
        data: {
          ownerId,
          name: 'صندوق ۲',
          location: undefined,
          isActive: true,
        },
      });
      expect(res.cashRegister._id).toBe(registerId);
    });

    it('writes nothing when the plan limit rejects the create', async () => {
      const ctx = setup();
      ctx.planLimits.assertCanCreate.mockRejectedValue(
        new BadRequestException('subscription.limit_reached'),
      );

      await expect(
        ctx.service.create(ownerId, { name: 'صندوق' } as never),
      ).rejects.toMatchObject({ message: 'subscription.limit_reached' });
      expect(ctx.prisma.cashRegister.create).not.toHaveBeenCalled();
    });
  });

  describe('update', () => {
    it('updates only the supplied fields of the owner register', async () => {
      const ctx = setup();
      ctx.prisma.cashRegister.findFirst.mockResolvedValue(registerRow());
      ctx.prisma.cashRegister.update.mockResolvedValue(
        registerRow({ name: 'صندوق اصلی' }),
      );

      await ctx.service.update(ownerId, registerId, {
        name: 'صندوق اصلی',
      } as never);

      expect(ctx.prisma.cashRegister.update).toHaveBeenCalledWith({
        where: { id: registerId },
        data: { name: 'صندوق اصلی' },
      });
    });

    it('does not update a foreign register', async () => {
      const ctx = setup();
      ctx.prisma.cashRegister.findFirst.mockResolvedValue(null);

      const err = await ctx.service
        .update(ownerId, registerId, { name: 'x' } as never)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(NotFoundException);
      expect(ctx.prisma.cashRegister.update).not.toHaveBeenCalled();
    });
  });

  describe('remove', () => {
    it('refuses to delete a register that still has an open shift', async () => {
      const ctx = setup();
      ctx.prisma.cashRegister.findFirst.mockResolvedValue(registerRow());
      ctx.prisma.shift.findFirst.mockResolvedValue({ id: randomUUID() });

      const err = await ctx.service
        .remove(ownerId, registerId)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(BadRequestException);
      expect((err as BadRequestException).message).toBe(
        'cash_register.has_open_shift',
      );
      expect(ctx.prisma.shift.findFirst).toHaveBeenCalledWith({
        where: { cashRegisterId: registerId, status: 'open' },
        select: { id: true },
      });
      expect(ctx.prisma.cashRegister.deleteMany).not.toHaveBeenCalled();
    });

    it('deletes the register when no shift is open', async () => {
      const ctx = setup();
      ctx.prisma.cashRegister.findFirst.mockResolvedValue(registerRow());
      ctx.prisma.shift.findFirst.mockResolvedValue(null);
      ctx.prisma.cashRegister.deleteMany.mockResolvedValue({ count: 1 });

      const res = await ctx.service.remove(ownerId, registerId);

      expect(ctx.prisma.cashRegister.deleteMany).toHaveBeenCalledWith({
        where: { id: registerId },
      });
      expect(res.message).toBe('cash_register.deleted');
    });
  });

  describe('list', () => {
    it('lists only the owner registers, newest first', async () => {
      const ctx = setup();
      ctx.prisma.cashRegister.findMany.mockResolvedValue([registerRow()]);

      const res = await ctx.service.list(ownerId);

      expect(ctx.prisma.cashRegister.findMany).toHaveBeenCalledWith({
        where: { ownerId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      });
      expect(res.items).toHaveLength(1);
      expect(res.items[0]._id).toBe(registerId);
      expect(res.items[0].location).toBeUndefined();
    });
  });

  describe('listForEmployee', () => {
    const callerId = randomUUID();

    it('lists only the registers linked to the caller', async () => {
      const ctx = setup();
      ctx.prisma.cashRegister.findMany.mockResolvedValue([registerRow()]);

      const res = await ctx.service.listForEmployee(ownerId, callerId);

      expect(ctx.prisma.cashRegister.findMany).toHaveBeenCalledWith({
        where: { ownerId, employees: { some: { employeeId: callerId } } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      });
      expect(res.items).toHaveLength(1);
      expect(res.items[0]._id).toBe(registerId);
    });

    it('returns an empty list when the caller has no links, without a 404', async () => {
      const ctx = setup();
      ctx.prisma.cashRegister.findMany.mockResolvedValue([]);

      const res = await ctx.service.listForEmployee(ownerId, callerId);

      expect(res).toEqual({ items: [] });
    });

    it('reads no rows when the caller id is malformed', async () => {
      const ctx = setup();

      const res = await ctx.service.listForEmployee(ownerId, 'not-a-uuid');

      expect(res).toEqual({ items: [] });
      expect(ctx.prisma.cashRegister.findMany).not.toHaveBeenCalled();
    });
  });
});
