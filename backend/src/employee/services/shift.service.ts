import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  isPrismaCode,
  isUniqueViolation,
  PRISMA_NOT_FOUND,
} from 'src/common/prisma/prisma-errors';
import { toUuidOrNull } from 'src/common/utils/uuid';
import { localDateWindow, resolveDateBound } from 'src/common/utils/date-range';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { ShiftSerializer } from '../serializers/employee.serializer';

const EMPTY_REPORT_TOTALS = {
  sessions: 0,
  openingCash: 0,
  closingCash: 0,
  expectedCash: 0,
  cashSalesTotal: 0,
  orderCount: 0,
  discrepancy: 0,
};

/**
 * Bucket rows by their non-null `employeeId`. The grouped queries filter the
 * id set, so a null id cannot come back; the guard keeps the map typed.
 */
function groupByEmployeeId<T extends { employeeId: string | null }>(
  rows: T[],
): Map<string, T[]> {
  const grouped = new Map<string, T[]>();
  for (const row of rows) {
    if (!row.employeeId) continue;
    const bucket = grouped.get(row.employeeId) ?? [];
    bucket.push(row);
    grouped.set(row.employeeId, bucket);
  }
  return grouped;
}

/**
 * Register sessions: clock-in/out plus the list, report and performance reads.
 *
 * Clock-in and close are both transactional row-lock operations: the register
 * lock serializes opens on one register so at most one open shift exists, and
 * the shift lock serializes closes so two requests cannot both snapshot and
 * write totals. Open reads derive live cash from the tender ledger; the close
 * snapshots cash tender totals and the shift update in one `$transaction`, so
 * the snapshot and the row are never written separately. A tender that commits
 * after the snapshot is outside the closed window by definition.
 */
@Injectable()
export class ShiftService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Row lock on the register for the rest of the transaction. Taking it before
   * the open checks serializes two clock-ins on the same register, so both
   * cannot observe "no open shift" and create one each. The lock also proves
   * ownership and active state, replacing a separate read.
   */
  private async lockRegister(
    tx: Prisma.TransactionClient,
    cashRegisterId: string,
    ownerId: string,
  ): Promise<void> {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM cash_registers
      WHERE id = ${cashRegisterId}::uuid
        AND "ownerId" = ${ownerId}::uuid
        AND "isActive" = true
      FOR UPDATE
    `;
    if (rows.length === 0) {
      throw new NotFoundException('cash_register.not_found');
    }
  }

  /**
   * Row lock on the shift for the rest of the transaction. The pre-read is only
   * a fast path; the locked row is the authority. A concurrent close either
   * wins the lock and flips the row first, or is refused here with nothing
   * written.
   */
  private async lockOpenShift(
    tx: Prisma.TransactionClient,
    shiftId: string,
  ): Promise<void> {
    const rows = await tx.$queryRaw<{ id: string; status: string }[]>`
      SELECT id, status FROM shifts
      WHERE id = ${shiftId}::uuid
      FOR UPDATE
    `;
    if (rows.length === 0) {
      throw new NotFoundException('shift.not_found');
    }
    if (rows[0].status !== 'open') {
      throw new BadRequestException('shift.already_closed');
    }
  }

  /** At most one open shift per register, checked under the register lock. */
  private async assertRegisterFree(
    tx: Prisma.TransactionClient,
    cashRegisterId: string,
  ): Promise<void> {
    const open = await tx.shift.findFirst({
      where: { cashRegisterId, status: 'open' },
      select: { id: true },
    });
    if (open) {
      throw new BadRequestException('shift.register_already_open');
    }
  }

  async clockIn(
    ownerId: string,
    employeeId: string | null | undefined,
    cashRegisterId: string,
    openingCash?: number,
  ) {
    const registerUuid = toUuidOrNull(cashRegisterId);
    if (!registerUuid) throw new NotFoundException('cash_register.not_found');

    // Owner self-open: no employee row is involved. The assignment check is
    // skipped — an owner is never "assigned" to their own register — but the
    // register must still be owned+active and only one owner-self open shift
    // (employeeId IS NULL) may exist per owner.
    if (employeeId === null || employeeId === undefined) {
      const shift = await this.prisma.$transaction(async (tx) => {
        await this.lockRegister(tx, registerUuid, ownerId);
        // Serialize same-owner self-opens across registers; the register lock
        // only covers one drawer.
        await tx.$queryRaw`
          SELECT id FROM users WHERE id = ${ownerId}::uuid FOR UPDATE
        `;

        const open = await tx.shift.findFirst({
          where: { ownerId, employeeId: null, status: 'open' },
          select: { id: true },
        });
        if (open) throw new BadRequestException('shift.already_open');

        await this.assertRegisterFree(tx, registerUuid);

        try {
          return tx.shift.create({
            data: {
              ownerId,
              employeeId: null,
              cashRegisterId: registerUuid,
              clockInAt: new Date(),
              status: 'open',
              notes: '',
              openingCash: openingCash ?? 0,
            },
          });
        } catch (err) {
          if (isUniqueViolation(err)) {
            throw new BadRequestException('shift.already_open');
          }
          throw err;
        }
      });
      return { shift: ShiftSerializer.serialize(shift) };
    }

    const employeeUuid = toUuidOrNull(employeeId);
    if (!employeeUuid) throw new NotFoundException('employee.not_found');

    const shift = await this.prisma.$transaction(async (tx) => {
      await this.lockRegister(tx, registerUuid, ownerId);
      // Serialize same-employee opens across registers. Lock order stays
      // register → person, so two clock-ins cannot deadlock each other.
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM employees
        WHERE id = ${employeeUuid}::uuid
          AND "ownerId" = ${ownerId}::uuid
          AND "isActive" = true
        FOR UPDATE
      `;
      if (locked.length === 0) {
        throw new NotFoundException('employee.not_found');
      }

      const emp = await tx.employee.findFirst({
        where: { id: employeeUuid, ownerId, isActive: true },
        include: { cashRegisters: { select: { cashRegisterId: true } } },
      });
      if (!emp) throw new NotFoundException('employee.not_found');

      const assigned = (emp.cashRegisters ?? []).some(
        (link) => link.cashRegisterId === registerUuid,
      );
      if (!assigned) {
        throw new ForbiddenException('shift.register_not_assigned');
      }

      const open = await tx.shift.findFirst({
        where: { employeeId: emp.id, status: 'open' },
        select: { id: true },
      });
      if (open) throw new BadRequestException('shift.already_open');

      await this.assertRegisterFree(tx, registerUuid);

      try {
        return tx.shift.create({
          data: {
            ownerId,
            employeeId: emp.id,
            cashRegisterId: registerUuid,
            clockInAt: new Date(),
            status: 'open',
            notes: '',
            openingCash: openingCash ?? 0,
          },
        });
      } catch (err) {
        if (isUniqueViolation(err)) {
          throw new BadRequestException('shift.already_open');
        }
        throw err;
      }
    });
    return { shift: ShiftSerializer.serialize(shift) };
  }

  async clockOut(
    ownerId: string,
    shiftId: string,
    employeeId: string | null,
    closingCash?: number,
    notes?: string,
  ) {
    const shiftUuid = toUuidOrNull(shiftId);
    if (!shiftUuid) throw new NotFoundException('shift.not_found');
    const shift = await this.prisma.shift.findFirst({
      where: { id: shiftUuid, ownerId },
    });
    if (!shift) throw new NotFoundException('shift.not_found');
    if (shift.status !== 'open') {
      throw new BadRequestException('shift.already_closed');
    }
    if (employeeId && shift.employeeId !== employeeId) {
      throw new NotFoundException('shift.not_owner');
    }

    const closedAt = new Date();

    try {
      const updated = await this.prisma.$transaction(async (tx) => {
        // The locked row, not the pre-read, decides whether this request may
        // close: two concurrent closes cannot both write.
        await this.lockOpenShift(tx, shift.id);

        // Cash in the drawer comes from the tender ledger, not the order's
        // creation-time paymentMethod: an order created as cash may be settled
        // by card and vice versa, and a split payment puts only part of its
        // total in the drawer. Refunds are deliberately not subtracted:
        // OrderRefund records an amount with no payment method, so the schema
        // cannot say whether cash left the drawer (an outside-order debt
        // settlement is the same: an AuditLog row, not a cash ledger). The
        // figure is gross cash tendered. orderCount stays the count of every
        // non-cancelled order in the window, so the activity figure is not
        // narrowed by method.
        let cashSalesTotal = 0;
        let orderCount = 0;
        if (shift.cashRegisterId) {
          const cashTenders = await tx.orderTender.aggregate({
            where: {
              method: 'cash',
              createdAt: { gte: shift.clockInAt, lte: closedAt },
              order: {
                userId: ownerId,
                cashRegisterId: shift.cashRegisterId,
                status: { not: 'cancelled' },
              },
            },
            _sum: { amount: true },
          });
          cashSalesTotal = cashTenders._sum.amount ?? 0;
          orderCount = await tx.order.count({
            where: {
              userId: ownerId,
              cashRegisterId: shift.cashRegisterId,
              createdAt: { gte: shift.clockInAt, lte: closedAt },
              status: { not: 'cancelled' },
            },
          });
        }

        const expectedCash = (shift.openingCash || 0) + cashSalesTotal;
        const closing =
          closingCash !== undefined ? closingCash : shift.closingCash;
        const discrepancy =
          closing === null || closing === undefined
            ? 0
            : closing - expectedCash;

        const updateResult = await tx.shift.updateMany({
          where: { id: shift.id, status: 'open' },
          data: {
            clockOutAt: closedAt,
            status: 'closed',
            ...(closingCash !== undefined ? { closingCash } : {}),
            ...(notes ? { notes } : {}),
            cashSalesTotal,
            orderCount,
            expectedCash,
            discrepancy,
          },
        });
        if (updateResult.count === 0) {
          throw new BadRequestException('shift.already_closed');
        }
        const updated = await tx.shift.findUnique({
          where: { id: shift.id },
        });
        if (!updated) throw new NotFoundException('shift.not_found');
        return updated;
      });
      return { shift: ShiftSerializer.serialize(updated) };
    } catch (err) {
      if (isPrismaCode(err, PRISMA_NOT_FOUND)) {
        throw new NotFoundException('shift.not_found');
      }
      throw err;
    }
  }

  /**
   * Live cash for an open shift: cash tenders on the register since clock-in.
   * Closed shifts (and shifts without a register) keep the totals stored at
   * close time. The values are passed as serializer extras so the wire shape
   * is unchanged.
   *
   * #493: the sum is the tender ledger's cash rows, the same derivation as
   * clockOut, so an open shift and its close report the same number for the
   * same data. An order's creation-time paymentMethod is not consulted.
   */
  private async liveCashFields(shift: {
    ownerId: string;
    status: string;
    cashRegisterId: string | null;
    clockInAt: Date;
    openingCash: number;
  }): Promise<{ cashSalesTotal?: number; expectedCash?: number }> {
    if (shift.status !== 'open' || !shift.cashRegisterId) return {};
    const cashTenders = await this.prisma.orderTender.aggregate({
      where: {
        method: 'cash',
        createdAt: { gte: shift.clockInAt, lte: new Date() },
        order: {
          userId: shift.ownerId,
          cashRegisterId: shift.cashRegisterId,
          status: { not: 'cancelled' },
        },
      },
      _sum: { amount: true },
    });
    const cashSalesTotal = cashTenders._sum.amount ?? 0;
    return {
      cashSalesTotal,
      expectedCash: (shift.openingCash ?? 0) + cashSalesTotal,
    };
  }

  async getOpenShift(employeeId: string) {
    const employeeUuid = toUuidOrNull(employeeId);
    if (!employeeUuid) return { shift: null };
    const shift = await this.prisma.shift.findFirst({
      where: { employeeId: employeeUuid, status: 'open' },
    });
    if (!shift) return { shift: null };
    return {
      shift: ShiftSerializer.serialize(shift, await this.liveCashFields(shift)),
    };
  }

  /**
   * Owner-self open shift (`employeeId IS NULL`). The employee open shift
   * above is keyed by employee; the owner self-open is keyed by owner, so it
   * needs its own read — a `{ shift: null }` answer is 200, never 404.
   */
  async getOpenOwnerShift(ownerId: string) {
    const ownerUuid = toUuidOrNull(ownerId);
    if (!ownerUuid) return { shift: null };
    const shift = await this.prisma.shift.findFirst({
      where: { ownerId: ownerUuid, employeeId: null, status: 'open' },
    });
    if (!shift) return { shift: null };
    return {
      shift: ShiftSerializer.serialize(shift, await this.liveCashFields(shift)),
    };
  }

  async list(
    ownerId: string,
    query: { employeeId?: string; from?: string; to?: string },
    forcedEmployeeId?: string | null,
  ) {
    const where: Prisma.ShiftWhereInput = { ownerId };
    if (forcedEmployeeId !== undefined && forcedEmployeeId !== null) {
      // Employee caller: the token identity wins and the query value is
      // ignored, so a caller can never widen the read to another employee.
      const forced = toUuidOrNull(forcedEmployeeId);
      if (!forced) return { items: [] };
      where.employeeId = forced;
    } else if (query.employeeId) {
      const employeeUuid = toUuidOrNull(query.employeeId);
      if (!employeeUuid) return { items: [] };
      where.employeeId = employeeUuid;
    }
    const clockInAt = localDateWindow(query.from, query.to);
    if (clockInAt) where.clockInAt = clockInAt;

    const items = await this.prisma.shift.findMany({
      where,
      orderBy: [{ clockInAt: 'desc' }, { id: 'desc' }],
      take: 200,
    });
    // Open rows carry live cash so the roster view is as current as «شیفت من».
    // Closed rows short-circuit inside `liveCashFields` without a query.
    return {
      items: await Promise.all(
        items.map(async (shift) =>
          ShiftSerializer.serialize(shift, await this.liveCashFields(shift)),
        ),
      ),
    };
  }

  /**
   * Per-employee activity over the window. Two grouped reads (shifts, orders
   * with their stock debits) serve the whole roster, so the round trips are
   * constant instead of two per employee; the grouping in memory preserves the
   * per-employee attribution.
   */
  async performance(
    ownerId: string,
    query: { from?: string; to?: string },
    forcedEmployeeId?: string | null,
  ) {
    let employees: { id: string; name: string; username: string }[];
    if (forcedEmployeeId !== undefined && forcedEmployeeId !== null) {
      // Employee caller: exactly one row for the caller, never the roster.
      const forced = toUuidOrNull(forcedEmployeeId);
      if (!forced) return { items: [] };
      const caller = await this.prisma.employee.findFirst({
        where: { id: forced, ownerId },
        select: { id: true, name: true, username: true },
      });
      if (!caller) return { items: [] };
      employees = [caller];
    } else {
      employees = await this.prisma.employee.findMany({
        where: { ownerId },
        select: { id: true, name: true, username: true },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
    }
    // An empty roster has nothing to attribute: no shift or order read.
    if (employees.length === 0) return { items: [] };
    const employeeIds = employees.map((emp) => emp.id);

    const from = query.from
      ? resolveDateBound(query.from, 'from')
      : new Date(Date.now() - 30 * 86400000);
    const to = query.to ? resolveDateBound(query.to, 'to') : new Date();

    // One read per source for the whole roster instead of two per employee.
    const [shifts, orders] = await Promise.all([
      this.prisma.shift.findMany({
        where: {
          ownerId,
          employeeId: { in: employeeIds },
          clockInAt: { gte: from, lte: to },
        },
        select: { employeeId: true, clockInAt: true, clockOutAt: true },
      }),
      this.prisma.order.findMany({
        where: {
          userId: ownerId,
          employeeId: { in: employeeIds },
          status: { not: 'cancelled' },
          createdAt: { gte: from, lte: to },
        },
        select: {
          employeeId: true,
          total: true,
          stockDebit: { select: { qtyBase: true, unitCost: true } },
        },
      }),
    ]);
    const shiftsByEmployee = groupByEmployeeId(shifts);
    const ordersByEmployee = groupByEmployeeId(orders);

    const result = employees.map((emp) => {
      const empShifts = shiftsByEmployee.get(emp.id) ?? [];
      const totalMinutes = empShifts.reduce((acc, s) => {
        const end = s.clockOutAt ? new Date(s.clockOutAt) : new Date();
        return (
          acc +
          Math.round((end.getTime() - new Date(s.clockInAt).getTime()) / 60000)
        );
      }, 0);

      // The order's own employee is the attribution: an order cannot be
      // booked by two employees touching its status, and owner/QR orders
      // (no employeeId) are not staff sales.
      const empOrders = ordersByEmployee.get(emp.id) ?? [];
      const ordersHandled = empOrders.length;
      let salesTotal = 0;
      let stockConsumedValue = 0;
      for (const o of empOrders) {
        salesTotal += o.total || 0;
        for (const d of o.stockDebit) {
          stockConsumedValue += (d.qtyBase || 0) * (d.unitCost || 0);
        }
      }

      return {
        employeeId: emp.id,
        name: emp.name,
        username: emp.username,
        shifts: empShifts.length,
        totalMinutes,
        ordersHandled,
        salesTotal,
        stockConsumedValue,
      };
    });
    return { items: result };
  }

  async getShift(ownerId: string, shiftId: string) {
    const id = toUuidOrNull(shiftId);
    if (!id) throw new NotFoundException('shift.not_found');
    const shift = await this.prisma.shift.findFirst({
      where: { id, ownerId },
    });
    if (!shift) throw new NotFoundException('shift.not_found');
    return {
      shift: ShiftSerializer.serialize(shift, await this.liveCashFields(shift)),
    };
  }

  async report(
    ownerId: string,
    query: { cashRegisterId?: string; from?: string; to?: string },
    forcedEmployeeId?: string | null,
  ) {
    const where: Prisma.ShiftWhereInput = { ownerId, status: 'closed' };
    if (forcedEmployeeId !== undefined && forcedEmployeeId !== null) {
      const forced = toUuidOrNull(forcedEmployeeId);
      if (!forced) {
        return {
          items: [],
          totals: { ...EMPTY_REPORT_TOTALS },
          total: 0,
          truncated: false,
        };
      }
      where.employeeId = forced;
    }
    if (query.cashRegisterId) {
      // A malformed filter must never widen the query to every register.
      const cashRegisterId = toUuidOrNull(query.cashRegisterId);
      if (!cashRegisterId) {
        return {
          items: [],
          totals: { ...EMPTY_REPORT_TOTALS },
          total: 0,
          truncated: false,
        };
      }
      where.cashRegisterId = cashRegisterId;
    }
    const clockInAt = localDateWindow(query.from, query.to);
    if (clockInAt) where.clockInAt = clockInAt;

    // One uncapped aggregate for the money/count and one capped page for the
    // rows: totals can never silently describe only the first 200 shifts.
    const [items, aggregate] = await Promise.all([
      this.prisma.shift.findMany({
        where,
        orderBy: [{ clockInAt: 'desc' }, { id: 'desc' }],
        take: 200,
      }),
      this.prisma.shift.aggregate({
        where,
        _count: true,
        _sum: {
          openingCash: true,
          closingCash: true,
          expectedCash: true,
          cashSalesTotal: true,
          orderCount: true,
          discrepancy: true,
        },
      }),
    ]);
    const total = aggregate._count;
    const sums = aggregate._sum;
    const totals = {
      sessions: total,
      openingCash: sums.openingCash ?? 0,
      closingCash: sums.closingCash ?? 0,
      expectedCash: sums.expectedCash ?? 0,
      cashSalesTotal: sums.cashSalesTotal ?? 0,
      orderCount: sums.orderCount ?? 0,
      discrepancy: sums.discrepancy ?? 0,
    };

    return {
      items: items.map((s) => ShiftSerializer.serialize(s)),
      totals,
      total,
      truncated: total > 200,
    };
  }
}
