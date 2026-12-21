import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { ShiftService } from './shift.service';

/**
 * Typed matcher helpers. `expect.any`/`expect.objectContaining` are typed
 * `any`, and assigning that into an expected object trips the strict
 * `no-unsafe-assignment` rule. The matcher itself is unchanged; only the
 * static type is `unknown`, which is what the comparison actually accepts.
 */
const anyValue = (type: unknown): unknown => expect.any(type);
const objectContaining = (expected: object): unknown =>
  expect.objectContaining(expected);

const ownerId = randomUUID();
const employeeId = randomUUID();
const otherEmployeeId = randomUUID();
const registerA = randomUUID();
const registerB = randomUUID();

function employeeRow(cashRegisters: string[] = [registerA]) {
  return {
    id: employeeId,
    ownerId,
    isActive: true,
    cashRegisters: cashRegisters.map((cashRegisterId) => ({
      cashRegisterId,
    })),
  };
}

function shiftRow(overrides: Record<string, unknown> = {}) {
  return {
    id: randomUUID(),
    ownerId,
    employeeId,
    cashRegisterId: registerA,
    clockInAt: new Date('2026-10-01T08:00:00.000Z'),
    clockOutAt: null,
    status: 'open',
    notes: '',
    openingCash: 100,
    closingCash: null,
    cashSalesTotal: 0,
    expectedCash: 0,
    discrepancy: 0,
    orderCount: 0,
    createdAt: new Date('2026-10-01T08:00:00.000Z'),
    updatedAt: new Date('2026-10-01T08:00:00.000Z'),
    ...overrides,
  } as Record<string, unknown>;
}

function createdShift(data: Record<string, unknown>) {
  return {
    id: randomUUID(),
    clockOutAt: null,
    closingCash: null,
    cashSalesTotal: 0,
    expectedCash: 0,
    discrepancy: 0,
    orderCount: 0,
    ...data,
  };
}

function setup() {
  const tx = {
    // The row locks: register at clock-in, shift at clock-out.
    $queryRaw: jest.fn(),
    employee: { findFirst: jest.fn() },
    shift: {
      findFirst: jest.fn(),
      create: jest.fn(),
      updateMany: jest.fn(),
      findUnique: jest.fn(),
    },
    order: { count: jest.fn().mockResolvedValue(0) },
    // #493: drawer cash is the cash tender sum, not the order's recorded
    // payment method.
    orderTender: {
      aggregate: jest.fn().mockResolvedValue({ _sum: { amount: 0 } }),
    },
  };
  // The callback form runs against the same delegates: the open checks and
  // the create are one unit of work, as are the aggregate and the close.
  const runTransaction = (run: (client: unknown) => Promise<unknown>) =>
    run(tx);
  const prisma = {
    employee: { findFirst: jest.fn(), findMany: jest.fn() },
    shift: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      aggregate: jest.fn().mockResolvedValue({ _count: 0, _sum: {} }),
    },
    order: { findMany: jest.fn() },
    orderTender: {
      aggregate: jest.fn().mockResolvedValue({ _sum: { amount: 0 } }),
    },
    $transaction: jest.fn(runTransaction),
  };
  const service = new ShiftService(prisma as never);
  return { service, prisma, tx };
}

/** The register lock query succeeded: the register is owned and active. */
function wireRegisterLock(ctx: ReturnType<typeof setup>, id = registerA) {
  ctx.tx.$queryRaw.mockResolvedValue([{ id }]);
}

function wireAssigned(ctx: ReturnType<typeof setup>) {
  wireRegisterLock(ctx);
  ctx.tx.employee.findFirst.mockResolvedValue(employeeRow([registerA]));
  ctx.tx.shift.findFirst.mockResolvedValue(null);
  ctx.tx.shift.create.mockImplementation(
    ({ data }: { data: Record<string, unknown> }) => createdShift(data),
  );
}

function wireSelfOpen(ctx: ReturnType<typeof setup>) {
  wireRegisterLock(ctx);
  ctx.tx.shift.findFirst.mockResolvedValue(null);
  ctx.tx.shift.create.mockImplementation(
    ({ data }: { data: Record<string, unknown> }) => createdShift(data),
  );
}

/** First recorded argument of a mock call, typed only where it is used. */
function callArg(mock: jest.Mock, index = 0): Record<string, unknown> {
  return (mock.mock.calls[index] as unknown[])[0] as Record<string, unknown>;
}

/** The SQL text of a tagged `$queryRaw` call, ignoring the bound values. */
function lockSql(mock: jest.Mock, index = 0): string {
  const call = mock.mock.calls[index] as unknown as [string[]];
  return call[0].join(' ');
}

function calledBefore(first: jest.Mock, second: jest.Mock) {
  return first.mock.invocationCallOrder[0] < second.mock.invocationCallOrder[0];
}

/** Every Prisma delegate call a read makes, so N+1 growth is visible. */
function prismaCalls(ctx: ReturnType<typeof setup>): number {
  const { employee, shift, order, orderTender, $transaction } = ctx.prisma;
  return [
    employee.findFirst,
    employee.findMany,
    shift.findFirst,
    shift.findMany,
    shift.aggregate,
    order.findMany,
    orderTender.aggregate,
    $transaction,
  ].reduce((count, mock) => count + mock.mock.calls.length, 0);
}

describe('ShiftService', () => {
  describe('clockIn register binding (#142)', () => {
    it('rejects clock-in on a valid register that is not assigned to the employee, and creates nothing', async () => {
      const ctx = setup();
      wireRegisterLock(ctx, registerB);
      ctx.tx.employee.findFirst.mockResolvedValue(employeeRow([registerA]));
      ctx.tx.shift.findFirst.mockResolvedValue(null);

      const err = await ctx.service
        .clockIn(ownerId, employeeId, registerB)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(ForbiddenException);
      expect((err as ForbiddenException).message).toBe(
        'shift.register_not_assigned',
      );
      expect(ctx.tx.shift.create).not.toHaveBeenCalled();
    });

    it('rejects clock-in when the employee has no assigned registers at all', async () => {
      const ctx = setup();
      wireRegisterLock(ctx);
      ctx.tx.employee.findFirst.mockResolvedValue(employeeRow([]));
      ctx.tx.shift.findFirst.mockResolvedValue(null);

      const err = await ctx.service
        .clockIn(ownerId, employeeId, registerA)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(ForbiddenException);
      expect(ctx.tx.shift.create).not.toHaveBeenCalled();
    });

    it('allows clock-in on an assigned register and records its id on the shift', async () => {
      const ctx = setup();
      wireAssigned(ctx);

      const res = await ctx.service.clockIn(ownerId, employeeId, registerA);

      expect(ctx.tx.shift.create).toHaveBeenCalledTimes(1);
      expect(ctx.tx.shift.create).toHaveBeenCalledWith({
        data: objectContaining({
          ownerId,
          employeeId,
          cashRegisterId: registerA,
          status: 'open',
        }),
      });
      expect(res.shift.cashRegisterId).toBe(registerA);
      expect(res.shift._id).toEqual(anyValue(String));
    });

    it('scopes the employee lookup to the owner and an active row inside the transaction', async () => {
      const ctx = setup();
      wireAssigned(ctx);

      await ctx.service.clockIn(ownerId, employeeId, registerA);

      expect(ctx.tx.employee.findFirst).toHaveBeenCalledWith({
        where: { id: employeeId, ownerId, isActive: true },
        include: { cashRegisters: { select: { cashRegisterId: true } } },
      });
    });

    it('keeps employee-not-found and creates nothing', async () => {
      const ctx = setup();
      wireRegisterLock(ctx);
      ctx.tx.employee.findFirst.mockResolvedValue(null);

      const err = await ctx.service
        .clockIn(ownerId, employeeId, registerA)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(NotFoundException);
      expect((err as NotFoundException).message).toBe('employee.not_found');
      expect(ctx.tx.shift.create).not.toHaveBeenCalled();
    });

    it('maps a unique violation on create to shift.already_open', async () => {
      const ctx = setup();
      wireAssigned(ctx);
      ctx.tx.shift.create.mockImplementation(() => {
        throw Object.assign(new Error('unique'), { code: 'P2002' });
      });

      const err = await ctx.service
        .clockIn(ownerId, employeeId, registerA)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(BadRequestException);
      expect((err as BadRequestException).message).toBe('shift.already_open');
    });

    it('reports an employee that vanishes under the lock as not found', async () => {
      const ctx = setup();
      ctx.tx.$queryRaw
        .mockResolvedValueOnce([{ id: registerA }])
        .mockResolvedValueOnce([]);

      const err = await ctx.service
        .clockIn(ownerId, employeeId, registerA)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(NotFoundException);
      expect((err as NotFoundException).message).toBe('employee.not_found');
      expect(ctx.tx.employee.findFirst).not.toHaveBeenCalled();
      expect(ctx.tx.shift.create).not.toHaveBeenCalled();
    });

    it('keeps cash-register-not-found for an unknown register and never reads the employee', async () => {
      const ctx = setup();
      ctx.tx.$queryRaw.mockResolvedValue([]);

      const err = await ctx.service
        .clockIn(ownerId, employeeId, registerB)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(NotFoundException);
      expect((err as NotFoundException).message).toBe(
        'cash_register.not_found',
      );
      expect(ctx.tx.employee.findFirst).not.toHaveBeenCalled();
      expect(ctx.tx.shift.create).not.toHaveBeenCalled();
    });

    it('keeps the already-open guard behind the assignment check', async () => {
      const ctx = setup();
      wireRegisterLock(ctx);
      ctx.tx.employee.findFirst.mockResolvedValue(employeeRow([registerA]));
      ctx.tx.shift.findFirst.mockResolvedValue({ id: randomUUID() });

      const err = await ctx.service
        .clockIn(ownerId, employeeId, registerA)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(BadRequestException);
      expect((err as BadRequestException).message).toBe('shift.already_open');
      expect(
        calledBefore(ctx.tx.employee.findFirst, ctx.tx.shift.findFirst),
      ).toBe(true);
      expect(ctx.tx.shift.create).not.toHaveBeenCalled();
    });

    it('refuses a second open shift on the same register and creates nothing', async () => {
      const ctx = setup();
      wireRegisterLock(ctx);
      ctx.tx.employee.findFirst.mockResolvedValue(employeeRow([registerA]));
      ctx.tx.shift.findFirst
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ id: randomUUID() });

      const err = await ctx.service
        .clockIn(ownerId, employeeId, registerA)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(BadRequestException);
      expect((err as BadRequestException).message).toBe(
        'shift.register_already_open',
      );
      expect(ctx.tx.shift.create).not.toHaveBeenCalled();
      expect(ctx.tx.shift.findFirst).toHaveBeenNthCalledWith(1, {
        where: { employeeId, status: 'open' },
        select: { id: true },
      });
      expect(ctx.tx.shift.findFirst).toHaveBeenNthCalledWith(2, {
        where: { cashRegisterId: registerA, status: 'open' },
        select: { id: true },
      });
    });

    it('takes the register row lock before checking and creating', async () => {
      const ctx = setup();
      wireAssigned(ctx);

      await ctx.service.clockIn(ownerId, employeeId, registerA);

      expect(lockSql(ctx.tx.$queryRaw)).toContain('cash_registers');
      expect(lockSql(ctx.tx.$queryRaw, 1)).toContain('employees');
      expect(lockSql(ctx.tx.$queryRaw)).toContain('FOR UPDATE');
      expect(lockSql(ctx.tx.$queryRaw, 1)).toContain('FOR UPDATE');
      expect(calledBefore(ctx.tx.$queryRaw, ctx.tx.shift.create)).toBe(true);
    });

    it('serializes two opens on one register: the second sees the shift the first created', async () => {
      const ctx = setup();
      wireAssigned(ctx);

      await ctx.service.clockIn(ownerId, employeeId, registerA);

      // The second caller has no open shift of their own but the register is
      // now taken, which is only observable after the row lock is acquired.
      ctx.tx.shift.findFirst
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ id: randomUUID() });
      const err = await ctx.service
        .clockIn(ownerId, employeeId, registerA)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(BadRequestException);
      expect((err as BadRequestException).message).toBe(
        'shift.register_already_open',
      );
      // Two calls per attempt: register lock + employee lock.
      expect(ctx.tx.$queryRaw).toHaveBeenCalledTimes(4);
      expect(ctx.tx.shift.create).toHaveBeenCalledTimes(1);
    });
  });

  describe('clockIn owner self-open', () => {
    it('opens an owner-self shift with a null employee and no assignment check', async () => {
      const ctx = setup();
      wireSelfOpen(ctx);

      const res = await ctx.service.clockIn(ownerId, null, registerA, 500);

      // The employee read is skipped entirely: an owner is never assigned.
      expect(ctx.tx.employee.findFirst).not.toHaveBeenCalled();
      expect(ctx.tx.shift.create).toHaveBeenCalledTimes(1);
      expect(ctx.tx.shift.create).toHaveBeenCalledWith({
        data: objectContaining({
          ownerId,
          employeeId: null,
          cashRegisterId: registerA,
          status: 'open',
          openingCash: 500,
        }),
      });
      expect(res.shift.employeeId).toBeUndefined();
      expect(res.shift.cashRegisterId).toBe(registerA);
      // Owner self-open also serializes on the user row, after the register.
      expect(lockSql(ctx.tx.$queryRaw, 1)).toContain('users');
    });

    it('defaults an absent openingCash to 0 and accepts an undefined employee as self-open', async () => {
      const ctx = setup();
      wireSelfOpen(ctx);

      const res = await ctx.service.clockIn(ownerId, undefined, registerA);

      expect(ctx.tx.shift.create).toHaveBeenCalledWith({
        data: objectContaining({ employeeId: null, openingCash: 0 }),
      });
      expect(res.shift.openingCash).toBe(0);
    });

    it('rejects a second owner-self open shift and creates nothing', async () => {
      const ctx = setup();
      wireRegisterLock(ctx);
      ctx.tx.shift.findFirst.mockResolvedValue({ id: randomUUID() });

      const err = await ctx.service
        .clockIn(ownerId, null, registerA)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(BadRequestException);
      expect((err as BadRequestException).message).toBe('shift.already_open');
      expect(ctx.tx.shift.create).not.toHaveBeenCalled();
    });

    it('maps a unique violation on self-open create to shift.already_open', async () => {
      const ctx = setup();
      wireSelfOpen(ctx);
      ctx.tx.shift.create.mockImplementation(() => {
        throw Object.assign(new Error('unique'), { code: 'P2002' });
      });

      const err = await ctx.service
        .clockIn(ownerId, null, registerA)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(BadRequestException);
      expect((err as BadRequestException).message).toBe('shift.already_open');
    });

    it('refuses a register that already has an open shift', async () => {
      const ctx = setup();
      wireRegisterLock(ctx);
      ctx.tx.shift.findFirst
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ id: randomUUID() });

      const err = await ctx.service
        .clockIn(ownerId, null, registerA)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(BadRequestException);
      expect((err as BadRequestException).message).toBe(
        'shift.register_already_open',
      );
      expect(ctx.tx.shift.create).not.toHaveBeenCalled();
    });

    it('scopes the owner-self open guard to the owner with a null employee', async () => {
      const ctx = setup();
      wireSelfOpen(ctx);

      await ctx.service.clockIn(ownerId, null, registerA);

      expect(ctx.tx.shift.findFirst).toHaveBeenNthCalledWith(1, {
        where: { ownerId, employeeId: null, status: 'open' },
        select: { id: true },
      });
    });

    it('reports an unknown register for a self-open and never checks employees', async () => {
      const ctx = setup();
      ctx.tx.$queryRaw.mockResolvedValue([]);

      const err = await ctx.service
        .clockIn(ownerId, null, registerB)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(NotFoundException);
      expect((err as NotFoundException).message).toBe(
        'cash_register.not_found',
      );
      expect(ctx.tx.employee.findFirst).not.toHaveBeenCalled();
      expect(ctx.tx.shift.create).not.toHaveBeenCalled();
    });
  });

  describe('clockOut cash accounting (#147)', () => {
    function wireClose(
      ctx: ReturnType<typeof setup>,
      shift: Record<string, unknown>,
    ) {
      ctx.prisma.shift.findFirst.mockResolvedValue(shift);
      ctx.tx.$queryRaw.mockResolvedValue([{ id: shift.id, status: 'open' }]);
      ctx.tx.shift.updateMany.mockImplementation(
        ({ data }: { data: Record<string, unknown> }) => {
          ctx.tx.shift.findUnique.mockResolvedValue({ ...shift, ...data });
          return { count: 1 };
        },
      );
    }

    it('computes expectedCash and a shortage discrepancy in one transaction with the shift update', async () => {
      const ctx = setup();
      const shift = shiftRow({ openingCash: 100 });
      wireClose(ctx, shift);
      ctx.tx.orderTender.aggregate.mockResolvedValue({ _sum: { amount: 100 } });
      ctx.tx.order.count.mockResolvedValue(2);

      const res = await ctx.service.clockOut(
        ownerId,
        shift.id as string,
        employeeId,
        180,
      );

      // The row lock, the aggregate and the shift write share one transaction.
      expect(ctx.prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(lockSql(ctx.tx.$queryRaw)).toContain('shifts');
      expect(lockSql(ctx.tx.$queryRaw)).toContain('FOR UPDATE');
      const lockRanFirst = calledBefore(
        ctx.tx.$queryRaw,
        ctx.tx.orderTender.aggregate,
      );
      expect(lockRanFirst).toBe(true);
      // The drawer sums cash tenders of this register/owner in the shift
      // window; the order's creation-time payment method is not consulted.
      expect(ctx.tx.orderTender.aggregate).toHaveBeenCalledWith({
        where: {
          method: 'cash',
          createdAt: {
            gte: shift.clockInAt,
            lte: anyValue(Date),
          },
          order: {
            userId: ownerId,
            cashRegisterId: registerA,
            status: { not: 'cancelled' },
          },
        },
        _sum: { amount: true },
      });
      expect(ctx.tx.order.count).toHaveBeenCalledWith({
        where: {
          userId: ownerId,
          cashRegisterId: registerA,
          createdAt: {
            gte: shift.clockInAt,
            lte: anyValue(Date),
          },
          status: { not: 'cancelled' },
        },
      });
      expect(ctx.tx.shift.updateMany).toHaveBeenCalledTimes(1);
      const update = callArg(ctx.tx.shift.updateMany);
      expect(update.where).toEqual({ id: shift.id, status: 'open' });
      expect(update.data).toMatchObject({
        status: 'closed',
        cashSalesTotal: 100,
        orderCount: 2,
        expectedCash: 200,
        closingCash: 180,
        discrepancy: -20,
      });
      expect(res.shift.expectedCash).toBe(200);
      expect(res.shift.discrepancy).toBe(-20);
      expect(res.shift.status).toBe('closed');
    });

    it('aggregates cash tenders only: card and credit cannot inflate expected cash, while orderCount stays activity', async () => {
      const ctx = setup();
      const shift = shiftRow({ openingCash: 50 });
      wireClose(ctx, shift);
      // The mock returns exactly what a cash-tender query matches: no card
      // revenue, but the count still reflects every non-cancelled order.
      ctx.tx.orderTender.aggregate.mockResolvedValue({ _sum: { amount: 30 } });
      ctx.tx.order.count.mockResolvedValue(4);

      await ctx.service.clockOut(ownerId, shift.id as string, employeeId, 80);

      const where = callArg(ctx.tx.orderTender.aggregate).where as Record<
        string,
        unknown
      >;
      expect(where).toMatchObject({
        method: 'cash',
        order: { status: { not: 'cancelled' } },
      });
      const countWhere = callArg(ctx.tx.order.count).where as Record<
        string,
        unknown
      >;
      expect(countWhere).toMatchObject({ status: { not: 'cancelled' } });
      expect(countWhere).not.toHaveProperty('paymentMethod');
      const data = callArg(ctx.tx.shift.updateMany).data as Record<
        string,
        unknown
      >;
      expect(data.cashSalesTotal).toBe(30);
      expect(data.expectedCash).toBe(80);
      expect(data.orderCount).toBe(4);
      expect(data.discrepancy).toBe(0);
    });

    it('leaves expected cash at the opening amount when no cash tender exists', async () => {
      const ctx = setup();
      const shift = shiftRow({ openingCash: 75 });
      wireClose(ctx, shift);
      ctx.tx.orderTender.aggregate.mockResolvedValue({ _sum: { amount: 0 } });
      ctx.tx.order.count.mockResolvedValue(3);

      const res = await ctx.service.clockOut(
        ownerId,
        shift.id as string,
        employeeId,
        75,
      );

      const data = callArg(ctx.tx.shift.updateMany).data as Record<
        string,
        unknown
      >;
      expect(data.cashSalesTotal).toBe(0);
      expect(data.expectedCash).toBe(75);
      expect(data.orderCount).toBe(3);
      expect(data.discrepancy).toBe(0);
      expect(res.shift.cashSalesTotal).toBe(0);
    });

    it('leaves discrepancy at 0 and keeps the stored closing cash when no count is given', async () => {
      const ctx = setup();
      const shift = shiftRow({ openingCash: 100 });
      wireClose(ctx, shift);
      ctx.tx.orderTender.aggregate.mockResolvedValue({ _sum: { amount: 25 } });
      ctx.tx.order.count.mockResolvedValue(1);

      const res = await ctx.service.clockOut(
        ownerId,
        shift.id as string,
        employeeId,
      );

      const data = callArg(ctx.tx.shift.updateMany).data as Record<
        string,
        unknown
      >;
      expect(data).not.toHaveProperty('closingCash');
      expect(data.expectedCash).toBe(125);
      expect(data.discrepancy).toBe(0);
      expect(res.shift.expectedCash).toBe(125);
      expect(res.shift.discrepancy).toBe(0);
    });

    // #493: the drawer is the tender ledger, not the order's creation-time
    // paymentMethod. Each case below mocks what the cash-only query matches.
    it('ignores a card tender on an order created as cash', async () => {
      const ctx = setup();
      const shift = shiftRow({ openingCash: 100 });
      wireClose(ctx, shift);
      // The order was created as cash but settled by card: no cash entered
      // the drawer, so the cash-tender query matches nothing.
      ctx.tx.orderTender.aggregate.mockResolvedValue({ _sum: { amount: 0 } });
      ctx.tx.order.count.mockResolvedValue(1);

      const res = await ctx.service.clockOut(
        ownerId,
        shift.id as string,
        employeeId,
        100,
      );

      expect(res.shift.cashSalesTotal).toBe(0);
      expect(res.shift.expectedCash).toBe(100);
      expect(res.shift.discrepancy).toBe(0);
      // The order still counts as activity.
      expect(res.shift.orderCount).toBe(1);
    });

    it('counts a cash tender on an order created as card', async () => {
      const ctx = setup();
      const shift = shiftRow({ openingCash: 20 });
      wireClose(ctx, shift);
      // Created as card, settled in cash: the drawer holds the money.
      ctx.tx.orderTender.aggregate.mockResolvedValue({ _sum: { amount: 80 } });
      ctx.tx.order.count.mockResolvedValue(1);

      const res = await ctx.service.clockOut(
        ownerId,
        shift.id as string,
        employeeId,
        100,
      );

      expect(res.shift.cashSalesTotal).toBe(80);
      expect(res.shift.expectedCash).toBe(100);
      expect(res.shift.discrepancy).toBe(0);
    });

    it('counts exactly the cash part of a mixed payment', async () => {
      const ctx = setup();
      const shift = shiftRow({ openingCash: 0 });
      wireClose(ctx, shift);
      // One order of 100 paid 40 cash + 60 card: only the 40 is in the drawer.
      ctx.tx.orderTender.aggregate.mockResolvedValue({ _sum: { amount: 40 } });
      ctx.tx.order.count.mockResolvedValue(1);

      const res = await ctx.service.clockOut(
        ownerId,
        shift.id as string,
        employeeId,
        40,
      );

      expect(res.shift.cashSalesTotal).toBe(40);
      expect(res.shift.expectedCash).toBe(40);
      expect(res.shift.discrepancy).toBe(0);
    });

    it('excludes cash tenders of cancelled orders', async () => {
      const ctx = setup();
      const shift = shiftRow({ openingCash: 50 });
      wireClose(ctx, shift);
      ctx.tx.orderTender.aggregate.mockResolvedValue({ _sum: { amount: 0 } });
      ctx.tx.order.count.mockResolvedValue(0);

      const res = await ctx.service.clockOut(
        ownerId,
        shift.id as string,
        employeeId,
        50,
      );

      const where = callArg(ctx.tx.orderTender.aggregate).where as {
        order: Record<string, unknown>;
      };
      expect(where.order).toMatchObject({ status: { not: 'cancelled' } });
      expect(res.shift.cashSalesTotal).toBe(0);
      expect(res.shift.expectedCash).toBe(50);
    });

    it('counts a tender paid during the shift on an order created before it', async () => {
      const ctx = setup();
      const shift = shiftRow({ openingCash: 10 });
      wireClose(ctx, shift);
      // The order predates the shift (so orderCount is 0) but its cash was
      // received inside the window: the tender window, not the order's
      // createdAt, decides.
      ctx.tx.orderTender.aggregate.mockResolvedValue({ _sum: { amount: 50 } });
      ctx.tx.order.count.mockResolvedValue(0);

      const res = await ctx.service.clockOut(
        ownerId,
        shift.id as string,
        employeeId,
        60,
      );

      expect(res.shift.cashSalesTotal).toBe(50);
      expect(res.shift.expectedCash).toBe(60);
      expect(res.shift.orderCount).toBe(0);
      expect(res.shift.discrepancy).toBe(0);
    });

    it('reports the same cash on close and on the live read for the same tenders', async () => {
      jest.useFakeTimers();
      try {
        const now = new Date('2026-10-01T18:00:00.000Z');
        jest.setSystemTime(now);
        const ctx = setup();
        const shift = shiftRow({ openingCash: 100 });
        wireClose(ctx, shift);
        const tenders = { _sum: { amount: 60 } };
        ctx.tx.orderTender.aggregate.mockResolvedValue(tenders);
        ctx.tx.order.count.mockResolvedValue(2);
        ctx.prisma.orderTender.aggregate.mockResolvedValue(tenders);

        const live = await ctx.service.getOpenShift(employeeId);
        const closed = await ctx.service.clockOut(
          ownerId,
          shift.id as string,
          employeeId,
          160,
        );

        expect(live.shift?.cashSalesTotal).toBe(60);
        expect(live.shift?.expectedCash).toBe(160);
        expect(closed.shift.cashSalesTotal).toBe(live.shift?.cashSalesTotal);
        expect(closed.shift.expectedCash).toBe(live.shift?.expectedCash);
        // Both paths use the same window: clock-in to the same instant.
        const liveWhere = callArg(ctx.prisma.orderTender.aggregate).where as {
          createdAt: { gte: Date; lte: Date };
        };
        const closeWhere = callArg(ctx.tx.orderTender.aggregate).where as {
          createdAt: { gte: Date; lte: Date };
        };
        const expectedWindow = { gte: shift.clockInAt, lte: now };
        expect(liveWhere.createdAt).toEqual(expectedWindow);
        expect(closeWhere.createdAt).toEqual(expectedWindow);
      } finally {
        jest.useRealTimers();
      }
    });

    it('rejects clock-out on an already closed shift without opening a transaction', async () => {
      const ctx = setup();
      const closed = shiftRow({
        status: 'closed',
        clockOutAt: new Date('2026-10-01T18:00:00.000Z'),
      });
      ctx.prisma.shift.findFirst.mockResolvedValue(closed);

      const err = await ctx.service
        .clockOut(ownerId, randomUUID(), employeeId, 10)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(BadRequestException);
      expect((err as BadRequestException).message).toBe('shift.already_closed');
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
      expect(ctx.tx.orderTender.aggregate).not.toHaveBeenCalled();
      expect(ctx.tx.shift.updateMany).not.toHaveBeenCalled();
    });

    it('rejects clock-out on an unknown shift', async () => {
      const ctx = setup();
      ctx.prisma.shift.findFirst.mockResolvedValue(null);

      const err = await ctx.service
        .clockOut(ownerId, randomUUID(), employeeId, 10)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(NotFoundException);
      expect((err as NotFoundException).message).toBe('shift.not_found');
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
      expect(ctx.tx.orderTender.aggregate).not.toHaveBeenCalled();
    });

    it('rejects clock-out by another employee and writes nothing', async () => {
      const ctx = setup();
      ctx.prisma.shift.findFirst.mockResolvedValue(
        shiftRow({ employeeId: randomUUID() }),
      );

      const err = await ctx.service
        .clockOut(ownerId, randomUUID(), employeeId, 10)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(NotFoundException);
      expect((err as NotFoundException).message).toBe('shift.not_owner');
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
      expect(ctx.tx.shift.updateMany).not.toHaveBeenCalled();
    });

    it('loses the close race: a row that is no longer open writes no totals', async () => {
      const ctx = setup();
      const shift = shiftRow();
      ctx.prisma.shift.findFirst.mockResolvedValue(shift);
      // The pre-read saw open; the locked row is already closed by the
      // winning request.
      ctx.tx.$queryRaw.mockResolvedValue([{ id: shift.id, status: 'closed' }]);

      const err = await ctx.service
        .clockOut(ownerId, shift.id as string, employeeId, 10)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(BadRequestException);
      expect((err as BadRequestException).message).toBe('shift.already_closed');
      expect(ctx.tx.orderTender.aggregate).not.toHaveBeenCalled();
      expect(ctx.tx.shift.updateMany).not.toHaveBeenCalled();
    });

    it('reports a shift that vanishes under the lock as not found', async () => {
      const ctx = setup();
      const shift = shiftRow();
      ctx.prisma.shift.findFirst.mockResolvedValue(shift);
      ctx.tx.$queryRaw.mockResolvedValue([]);

      const err = await ctx.service
        .clockOut(ownerId, shift.id as string, employeeId, 10)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(NotFoundException);
      expect((err as NotFoundException).message).toBe('shift.not_found');
      expect(ctx.tx.orderTender.aggregate).not.toHaveBeenCalled();
      expect(ctx.tx.shift.updateMany).not.toHaveBeenCalled();
    });

    it('reports already_closed when the conditional update affects no rows', async () => {
      const ctx = setup();
      const shift = shiftRow();
      ctx.prisma.shift.findFirst.mockResolvedValue(shift);
      ctx.tx.$queryRaw.mockResolvedValue([{ id: shift.id, status: 'open' }]);
      ctx.tx.orderTender.aggregate.mockResolvedValue({ _sum: { amount: 0 } });
      ctx.tx.order.count.mockResolvedValue(0);
      ctx.tx.shift.updateMany.mockResolvedValue({ count: 0 });

      const err = await ctx.service
        .clockOut(ownerId, shift.id as string, employeeId, 10)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(BadRequestException);
      expect((err as BadRequestException).message).toBe('shift.already_closed');
      expect(ctx.tx.shift.findUnique).not.toHaveBeenCalled();
    });

    it('does not update the shift when the tender aggregate fails', async () => {
      const ctx = setup();
      const shift = shiftRow();
      wireClose(ctx, shift);
      ctx.tx.orderTender.aggregate.mockRejectedValue(new Error('db down'));

      await expect(
        ctx.service.clockOut(ownerId, shift.id as string, employeeId, 10),
      ).rejects.toThrow('db down');

      expect(ctx.tx.shift.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('reads', () => {
    it('returns the open shift with live cash totals, serialized with ISO dates', async () => {
      const ctx = setup();
      const shift = shiftRow({ openingCash: 100 });
      ctx.prisma.shift.findFirst.mockResolvedValue(shift);
      ctx.prisma.orderTender.aggregate.mockResolvedValue({
        _sum: { amount: 25 },
      });

      const res = await ctx.service.getOpenShift(employeeId);

      expect(ctx.prisma.shift.findFirst).toHaveBeenCalledWith({
        where: { employeeId, status: 'open' },
      });
      expect(ctx.prisma.orderTender.aggregate).toHaveBeenCalledWith({
        where: {
          method: 'cash',
          createdAt: { gte: shift.clockInAt, lte: anyValue(Date) },
          order: {
            userId: ownerId,
            cashRegisterId: registerA,
            status: { not: 'cancelled' },
          },
        },
        _sum: { amount: true },
      });
      expect(res.shift?.cashSalesTotal).toBe(25);
      expect(res.shift?.expectedCash).toBe(125);
      expect(res.shift?._id).toBe(shift.id);
      expect(res.shift?.clockInAt).toBe('2026-10-01T08:00:00.000Z');
      expect(res.shift?.clockOutAt).toBeNull();
    });

    it('returns a null open shift when none exists or the id is malformed', async () => {
      const ctx = setup();
      ctx.prisma.shift.findFirst.mockResolvedValue(null);

      await expect(ctx.service.getOpenShift(employeeId)).resolves.toEqual({
        shift: null,
      });
      await expect(ctx.service.getOpenShift('not-a-uuid')).resolves.toEqual({
        shift: null,
      });
      expect(ctx.prisma.shift.findFirst).toHaveBeenCalledTimes(1);
      expect(ctx.prisma.orderTender.aggregate).not.toHaveBeenCalled();
    });

    it('lists the owner shifts with the date window, newest first, capped at 200', async () => {
      const ctx = setup();
      const shift = shiftRow();
      ctx.prisma.shift.findMany.mockResolvedValue([shift]);

      const res = await ctx.service.list(ownerId, {
        employeeId,
        from: '2026-10-01',
        to: '2026-10-02',
      });

      expect(ctx.prisma.shift.findMany).toHaveBeenCalledWith({
        where: {
          ownerId,
          employeeId,
          clockInAt: {
            gte: new Date(2026, 9, 1, 0, 0, 0, 0),
            lte: new Date(2026, 9, 2, 23, 59, 59, 999),
          },
        },
        orderBy: [{ clockInAt: 'desc' }, { id: 'desc' }],
        take: 200,
      });
      expect(res.items[0]._id).toBe(shift.id);
    });

    it('adds live cash to an open row in the list, not the stored zero', async () => {
      const ctx = setup();
      ctx.prisma.shift.findMany.mockResolvedValue([
        shiftRow({ status: 'open', openingCash: 100 }),
      ]);
      ctx.prisma.orderTender.aggregate.mockResolvedValue({
        _sum: { amount: 25 },
      });

      const res = await ctx.service.list(ownerId, {});

      expect(ctx.prisma.orderTender.aggregate).toHaveBeenCalledWith({
        where: {
          method: 'cash',
          createdAt: { gte: anyValue(Date), lte: anyValue(Date) },
          order: {
            userId: ownerId,
            cashRegisterId: registerA,
            status: { not: 'cancelled' },
          },
        },
        _sum: { amount: true },
      });
      expect(res.items[0]).toMatchObject({
        status: 'open',
        cashSalesTotal: 25,
        expectedCash: 125,
      });
    });

    it('reads no rows when the employee filter is malformed', async () => {
      const ctx = setup();

      await expect(
        ctx.service.list(ownerId, { employeeId: 'not-a-uuid' }),
      ).resolves.toEqual({ items: [] });
      expect(ctx.prisma.shift.findMany).not.toHaveBeenCalled();
      expect(ctx.prisma.shift.aggregate).not.toHaveBeenCalled();
    });

    it('includes the whole final local day when to is a bare date', async () => {
      const ctx = setup();
      ctx.prisma.shift.findMany.mockResolvedValue([]);

      await ctx.service.report(ownerId, { to: '2026-09-30' });

      const where = callArg(ctx.prisma.shift.findMany).where as {
        clockInAt: { lte: Date };
      };
      // A bare `to` is the last local millisecond, not UTC midnight.
      expect(where.clockInAt.lte).toEqual(
        new Date(2026, 8, 30, 23, 59, 59, 999),
      );
    });

    it('reports closed shifts with their cash totals', async () => {
      const ctx = setup();
      ctx.prisma.shift.findMany.mockResolvedValue([
        shiftRow({
          status: 'closed',
          openingCash: 10,
          closingCash: 120,
          expectedCash: 110,
          cashSalesTotal: 100,
          orderCount: 3,
          discrepancy: 10,
        }),
      ]);
      ctx.prisma.shift.aggregate.mockResolvedValue({
        _count: 1,
        _sum: {
          openingCash: 10,
          closingCash: 120,
          expectedCash: 110,
          cashSalesTotal: 100,
          orderCount: 3,
          discrepancy: 10,
        },
      });

      const res = await ctx.service.report(ownerId, {
        cashRegisterId: registerA,
      });

      expect(ctx.prisma.shift.findMany).toHaveBeenCalledWith(
        objectContaining({
          where: objectContaining({
            ownerId,
            status: 'closed',
            cashRegisterId: registerA,
          }),
          take: 200,
        }),
      );
      expect(res.totals).toMatchObject({
        sessions: 1,
        openingCash: 10,
        closingCash: 120,
        expectedCash: 110,
        cashSalesTotal: 100,
        orderCount: 3,
        discrepancy: 10,
      });
      expect(res.items).toHaveLength(1);
      expect(res.total).toBe(1);
      expect(res.truncated).toBe(false);
      // Both reads use the very same owner/register/date filter.
      expect(callArg(ctx.prisma.shift.aggregate).where).toEqual(
        callArg(ctx.prisma.shift.findMany).where,
      );
    });

    it('totals all 201 closed shifts while returning a 200-row page', async () => {
      const ctx = setup();
      ctx.prisma.shift.findMany.mockResolvedValue(
        Array.from({ length: 200 }, (_, index) =>
          shiftRow({ status: 'closed', openingCash: index + 1 }),
        ),
      );
      ctx.prisma.shift.aggregate.mockResolvedValue({
        _count: 201,
        _sum: {
          openingCash: 20301,
          closingCash: 40200,
          expectedCash: 30150,
          cashSalesTotal: 10050,
          orderCount: 201,
          discrepancy: 1005,
        },
      });

      const res = await ctx.service.report(ownerId, {});

      expect(res.items).toHaveLength(200);
      expect(res.total).toBe(201);
      expect(res.truncated).toBe(true);
      expect(res.totals).toEqual({
        sessions: 201,
        openingCash: 20301,
        closingCash: 40200,
        expectedCash: 30150,
        cashSalesTotal: 10050,
        orderCount: 201,
        discrepancy: 1005,
      });
    });

    it('does not mark a report truncated at exactly 200 shifts', async () => {
      const ctx = setup();
      ctx.prisma.shift.findMany.mockResolvedValue([]);
      ctx.prisma.shift.aggregate.mockResolvedValue({
        _count: 200,
        _sum: {},
      });

      const res = await ctx.service.report(ownerId, {});

      expect(res.total).toBe(200);
      expect(res.truncated).toBe(false);
      expect(res.totals.sessions).toBe(200);
    });

    it('never widens the report when the register filter is malformed', async () => {
      const ctx = setup();

      const res = await ctx.service.report(ownerId, {
        cashRegisterId: 'not-a-uuid',
      });

      expect(res).toEqual({
        items: [],
        totals: anyValue(Object),
        total: 0,
        truncated: false,
      });
      expect(ctx.prisma.shift.findMany).not.toHaveBeenCalled();
      expect(ctx.prisma.shift.aggregate).not.toHaveBeenCalled();
    });

    it('attributes performance to the employee named on the order, not the status history', async () => {
      const ctx = setup();
      ctx.prisma.employee.findMany.mockResolvedValue([
        { id: employeeId, name: 'علی', username: 'ali' },
      ]);
      ctx.prisma.shift.findMany.mockResolvedValue([
        {
          employeeId,
          clockInAt: new Date('2026-10-01T08:00:00.000Z'),
          clockOutAt: new Date('2026-10-01T10:00:00.000Z'),
        },
      ]);
      ctx.prisma.order.findMany.mockResolvedValue([
        {
          employeeId,
          total: 100,
          stockDebit: [{ qtyBase: 2, unitCost: 5 }],
        },
      ]);

      const res = await ctx.service.performance(ownerId, {
        from: '2026-10-01',
        to: '2026-10-02',
      });

      // One read for the whole roster, still scoped to the owner and window.
      expect(ctx.prisma.shift.findMany).toHaveBeenCalledWith({
        where: {
          ownerId,
          employeeId: { in: [employeeId] },
          clockInAt: {
            gte: new Date(2026, 9, 1, 0, 0, 0, 0),
            lte: new Date(2026, 9, 2, 23, 59, 59, 999),
          },
        },
        select: { employeeId: true, clockInAt: true, clockOutAt: true },
      });
      expect(ctx.prisma.order.findMany).toHaveBeenCalledWith({
        where: {
          userId: ownerId,
          employeeId: { in: [employeeId] },
          status: { not: 'cancelled' },
          createdAt: {
            gte: new Date(2026, 9, 1, 0, 0, 0, 0),
            lte: new Date(2026, 9, 2, 23, 59, 59, 999),
          },
        },
        select: {
          employeeId: true,
          total: true,
          stockDebit: { select: { qtyBase: true, unitCost: true } },
        },
      });
      expect(res.items[0]).toEqual({
        employeeId,
        name: 'علی',
        username: 'ali',
        shifts: 1,
        totalMinutes: 120,
        ordersHandled: 1,
        salesTotal: 100,
        stockConsumedValue: 10,
      });
    });

    it('runs a constant number of Prisma queries for 1 employee and for 20', async () => {
      const single = setup();
      single.prisma.employee.findMany.mockResolvedValue([
        { id: employeeId, name: 'علی', username: 'ali' },
      ]);
      single.prisma.shift.findMany.mockResolvedValue([]);
      single.prisma.order.findMany.mockResolvedValue([]);
      await single.service.performance(ownerId, {
        from: '2026-10-01',
        to: '2026-10-02',
      });

      const roster = setup();
      roster.prisma.employee.findMany.mockResolvedValue(
        Array.from({ length: 20 }, (_, index) => ({
          id: randomUUID(),
          name: `کارمند ${index}`,
          username: `employee${index}`,
        })),
      );
      roster.prisma.shift.findMany.mockResolvedValue([]);
      roster.prisma.order.findMany.mockResolvedValue([]);
      await roster.service.performance(ownerId, {
        from: '2026-10-01',
        to: '2026-10-02',
      });

      // Roster read + one grouped shift read + one grouped order read. The id
      // list widens with the roster; the number of round trips does not.
      expect(prismaCalls(single)).toBe(3);
      expect(prismaCalls(roster)).toBe(3);
      expect(roster.prisma.shift.findMany).toHaveBeenCalledTimes(1);
      expect(roster.prisma.order.findMany).toHaveBeenCalledTimes(1);
    });

    it('does not attribute an owner or QR order with no employeeId to staff', async () => {
      const ctx = setup();
      ctx.prisma.employee.findMany.mockResolvedValue([
        { id: employeeId, name: 'علی', username: 'ali' },
      ]);
      ctx.prisma.shift.findMany.mockResolvedValue([]);
      // The employeeId filter is what excludes owner/QR orders: a row with a
      // null employeeId can never match the id set.
      ctx.prisma.order.findMany.mockResolvedValue([]);

      const res = await ctx.service.performance(ownerId, {});

      expect(ctx.prisma.order.findMany).toHaveBeenCalledWith(
        objectContaining({
          where: objectContaining({
            employeeId: { in: [employeeId] },
            status: { not: 'cancelled' },
          }),
        }),
      );
      expect(res.items[0]).toMatchObject({
        ordersHandled: 0,
        salesTotal: 0,
        stockConsumedValue: 0,
      });
    });

    it('counts one order exactly once across a two-employee roster', async () => {
      const ctx = setup();
      ctx.prisma.employee.findMany.mockResolvedValue([
        { id: employeeId, name: 'علی', username: 'ali' },
        { id: otherEmployeeId, name: 'رضا', username: 'reza' },
      ]);
      ctx.prisma.shift.findMany.mockResolvedValue([]);
      // Grouped by employeeId: the single row lands on its own employee only.
      ctx.prisma.order.findMany.mockResolvedValue([
        { employeeId, total: 100, stockDebit: [] },
      ]);

      const res = await ctx.service.performance(ownerId, {});

      expect(ctx.prisma.order.findMany).toHaveBeenCalledTimes(1);
      expect(res.items[0]).toMatchObject({
        employeeId,
        ordersHandled: 1,
        salesTotal: 100,
      });
      expect(res.items[1]).toMatchObject({
        employeeId: otherEmployeeId,
        ordersHandled: 0,
        salesTotal: 0,
      });
    });

    it('sums orders and stock debits per employee from the grouped rows', async () => {
      const ctx = setup();
      ctx.prisma.employee.findMany.mockResolvedValue([
        { id: employeeId, name: 'علی', username: 'ali' },
        { id: otherEmployeeId, name: 'رضا', username: 'reza' },
      ]);
      ctx.prisma.shift.findMany.mockResolvedValue([]);
      ctx.prisma.order.findMany.mockResolvedValue([
        {
          employeeId,
          total: 100,
          stockDebit: [
            { qtyBase: 1.5, unitCost: 2 },
            { qtyBase: 0.25, unitCost: 8 },
          ],
        },
        { employeeId, total: 50, stockDebit: [] },
        {
          employeeId: otherEmployeeId,
          total: 30,
          stockDebit: [{ qtyBase: 2, unitCost: 5 }],
        },
      ]);

      const res = await ctx.service.performance(ownerId, {});

      expect(res.items[0]).toMatchObject({
        ordersHandled: 2,
        salesTotal: 150,
        stockConsumedValue: 5,
      });
      expect(res.items[1]).toMatchObject({
        ordersHandled: 1,
        salesTotal: 30,
        stockConsumedValue: 10,
      });
    });

    it('groups shifts per employee and counts an open shift up to now', async () => {
      jest.useFakeTimers();
      try {
        jest.setSystemTime(new Date('2026-10-01T12:00:00.000Z'));
        const ctx = setup();
        ctx.prisma.employee.findMany.mockResolvedValue([
          { id: employeeId, name: 'علی', username: 'ali' },
          { id: otherEmployeeId, name: 'رضا', username: 'reza' },
        ]);
        ctx.prisma.shift.findMany.mockResolvedValue([
          {
            employeeId,
            clockInAt: new Date('2026-10-01T08:00:00.000Z'),
            clockOutAt: new Date('2026-10-01T10:00:00.000Z'),
          },
          {
            employeeId,
            clockInAt: new Date('2026-10-01T11:30:00.000Z'),
            clockOutAt: null,
          },
          {
            employeeId: otherEmployeeId,
            clockInAt: new Date('2026-10-01T09:00:00.000Z'),
            clockOutAt: new Date('2026-10-01T09:45:00.000Z'),
          },
        ]);
        ctx.prisma.order.findMany.mockResolvedValue([]);

        const res = await ctx.service.performance(ownerId, {
          from: '2026-10-01',
          to: '2026-10-02',
        });

        // 120 closed + 30 still open for the first, 45 for the second.
        expect(res.items[0]).toMatchObject({ shifts: 2, totalMinutes: 150 });
        expect(res.items[1]).toMatchObject({ shifts: 1, totalMinutes: 45 });
      } finally {
        jest.useRealTimers();
      }
    });

    it('ignores a grouped order for an employee outside the roster', async () => {
      const ctx = setup();
      ctx.prisma.employee.findMany.mockResolvedValue([
        { id: employeeId, name: 'علی', username: 'ali' },
      ]);
      ctx.prisma.shift.findMany.mockResolvedValue([]);
      ctx.prisma.order.findMany.mockResolvedValue([
        { employeeId: randomUUID(), total: 999, stockDebit: [] },
      ]);

      const res = await ctx.service.performance(ownerId, {});

      expect(res.items[0]).toMatchObject({
        employeeId,
        ordersHandled: 0,
        salesTotal: 0,
      });
    });

    it('reads no shifts or orders when the roster is empty', async () => {
      const ctx = setup();
      ctx.prisma.employee.findMany.mockResolvedValue([]);

      const res = await ctx.service.performance(ownerId, {});

      expect(res).toEqual({ items: [] });
      expect(ctx.prisma.shift.findMany).not.toHaveBeenCalled();
      expect(ctx.prisma.order.findMany).not.toHaveBeenCalled();
    });

    it('reads one owner shift and reports a foreign id as not found', async () => {
      const ctx = setup();
      const shift = shiftRow({ openingCash: 40 });
      ctx.prisma.shift.findFirst.mockResolvedValue(shift);
      ctx.prisma.orderTender.aggregate.mockResolvedValue({
        _sum: { amount: 10 },
      });

      const res = await ctx.service.getShift(ownerId, shift.id as string);
      expect(res.shift._id).toBe(shift.id);
      expect(res.shift.cashSalesTotal).toBe(10);
      expect(res.shift.expectedCash).toBe(50);
      expect(ctx.prisma.shift.findFirst).toHaveBeenCalledWith({
        where: { id: shift.id, ownerId },
      });

      ctx.prisma.shift.findFirst.mockResolvedValue(null);
      const err = await ctx.service
        .getShift(ownerId, randomUUID())
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(NotFoundException);
      expect((err as NotFoundException).message).toBe('shift.not_found');
    });

    it('keeps stored totals for a closed shift and computes no live cash', async () => {
      const ctx = setup();
      const shift = shiftRow({
        status: 'closed',
        cashSalesTotal: 90,
        expectedCash: 120,
      });
      ctx.prisma.shift.findFirst.mockResolvedValue(shift);

      const res = await ctx.service.getShift(ownerId, shift.id as string);

      expect(ctx.prisma.orderTender.aggregate).not.toHaveBeenCalled();
      expect(res.shift.cashSalesTotal).toBe(90);
      expect(res.shift.expectedCash).toBe(120);
    });
  });

  describe('owner-self open shift', () => {
    it('returns the owner-self open shift with live cash, keyed by owner with a null employee', async () => {
      const ctx = setup();
      const shift = shiftRow({ employeeId: null, openingCash: 100 });
      ctx.prisma.shift.findFirst.mockResolvedValue(shift);
      ctx.prisma.orderTender.aggregate.mockResolvedValue({
        _sum: { amount: 20 },
      });

      const res = await ctx.service.getOpenOwnerShift(ownerId);

      expect(ctx.prisma.shift.findFirst).toHaveBeenCalledWith({
        where: { ownerId, employeeId: null, status: 'open' },
      });
      expect(ctx.prisma.orderTender.aggregate).toHaveBeenCalledWith({
        where: {
          method: 'cash',
          createdAt: { gte: shift.clockInAt, lte: anyValue(Date) },
          order: {
            userId: ownerId,
            cashRegisterId: registerA,
            status: { not: 'cancelled' },
          },
        },
        _sum: { amount: true },
      });
      expect(res.shift?.cashSalesTotal).toBe(20);
      expect(res.shift?.expectedCash).toBe(120);
      expect(res.shift?._id).toBe(shift.id);
      expect(res.shift?.employeeId).toBeUndefined();
    });

    it('returns a null shift when no owner-self shift is open or the owner id is malformed', async () => {
      const ctx = setup();
      ctx.prisma.shift.findFirst.mockResolvedValue(null);

      await expect(ctx.service.getOpenOwnerShift(ownerId)).resolves.toEqual({
        shift: null,
      });
      await expect(
        ctx.service.getOpenOwnerShift('not-a-uuid'),
      ).resolves.toEqual({ shift: null });
      expect(ctx.prisma.shift.findFirst).toHaveBeenCalledTimes(1);
      expect(ctx.prisma.orderTender.aggregate).not.toHaveBeenCalled();
    });
  });

  describe('employee-forced reads', () => {
    it('forces the list to the caller and ignores the query employee', async () => {
      const ctx = setup();
      const shift = shiftRow();
      ctx.prisma.shift.findMany.mockResolvedValue([shift]);

      const res = await ctx.service.list(
        ownerId,
        { employeeId: registerA, from: '2026-10-01' },
        employeeId,
      );

      expect(ctx.prisma.shift.findMany).toHaveBeenCalledWith({
        where: {
          ownerId,
          employeeId,
          clockInAt: { gte: new Date(2026, 9, 1, 0, 0, 0, 0) },
        },
        orderBy: [{ clockInAt: 'desc' }, { id: 'desc' }],
        take: 200,
      });
      expect(res.items).toHaveLength(1);
    });

    it('reads no rows when the forced employee id is malformed', async () => {
      const ctx = setup();

      await expect(
        ctx.service.list(ownerId, {}, 'not-a-uuid'),
      ).resolves.toEqual({ items: [] });
      expect(ctx.prisma.shift.findMany).not.toHaveBeenCalled();
      expect(ctx.prisma.shift.aggregate).not.toHaveBeenCalled();
    });

    it('forces the report to closed shifts of the caller', async () => {
      const ctx = setup();
      ctx.prisma.shift.findMany.mockResolvedValue([]);

      await ctx.service.report(
        ownerId,
        { cashRegisterId: registerA },
        employeeId,
      );

      expect(ctx.prisma.shift.findMany).toHaveBeenCalledWith(
        objectContaining({
          where: objectContaining({
            ownerId,
            status: 'closed',
            employeeId,
            cashRegisterId: registerA,
          }),
        }),
      );
    });

    it('reads no report rows when the forced employee id is malformed', async () => {
      const ctx = setup();

      const res = await ctx.service.report(ownerId, {}, 'not-a-uuid');

      expect(res).toEqual({
        items: [],
        totals: anyValue(Object),
        total: 0,
        truncated: false,
      });
      expect(ctx.prisma.shift.findMany).not.toHaveBeenCalled();
      expect(ctx.prisma.shift.aggregate).not.toHaveBeenCalled();
    });

    it('returns exactly one performance row for the caller', async () => {
      const ctx = setup();
      ctx.prisma.employee.findFirst.mockResolvedValue({
        id: employeeId,
        name: 'علی',
        username: 'ali',
      });
      ctx.prisma.shift.findMany.mockResolvedValue([]);
      ctx.prisma.order.findMany.mockResolvedValue([]);

      const res = await ctx.service.performance(
        ownerId,
        { from: '2026-10-01', to: '2026-10-02' },
        employeeId,
      );

      // Ownership is part of the lookup: a foreign caller reads no roster.
      expect(ctx.prisma.employee.findFirst).toHaveBeenCalledWith({
        where: { id: employeeId, ownerId },
        select: { id: true, name: true, username: true },
      });
      expect(ctx.prisma.employee.findMany).not.toHaveBeenCalled();
      expect(res.items).toHaveLength(1);
      expect(res.items[0]).toMatchObject({ employeeId });
    });

    it('returns no performance rows for a caller the owner does not own', async () => {
      const ctx = setup();
      ctx.prisma.employee.findFirst.mockResolvedValue(null);

      const res = await ctx.service.performance(ownerId, {}, employeeId);

      expect(res).toEqual({ items: [] });
      expect(ctx.prisma.shift.findMany).not.toHaveBeenCalled();
      expect(ctx.prisma.order.findMany).not.toHaveBeenCalled();
    });
  });
});
