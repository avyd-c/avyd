import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PlanLimitsService } from 'src/subscription/services/plan-limits.service';
import {
  isPrismaCode,
  PRISMA_NOT_FOUND,
} from 'src/common/prisma/prisma-errors';
import { toUuidOrNull } from 'src/common/utils/uuid';
import { localDateWindow } from 'src/common/utils/date-range';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  CreateCashRegisterDto,
  UpdateCashRegisterDto,
} from '../dto/cash-register.dto';
import { CashRegisterSerializer } from '../serializers/employee.serializer';

type PaymentMethodKey = 'cash' | 'card' | 'credit' | 'unknown';

/**
 * Cash registers and the per-register sales/shift report.
 *
 * Prisma rows are plain values; every read is owner-scoped and a foreign id is
 * a 404. The report is aggregated in SQL (one grouped row per payment method,
 * one row for the shifts) so an old register with an unbounded history costs
 * constant memory, while the response keeps the old contract's exact shape.
 */
@Injectable()
export class CashRegisterService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly planLimits: PlanLimitsService,
  ) {}

  async create(ownerId: string, dto: CreateCashRegisterDto) {
    await this.planLimits.assertCanCreate(ownerId, 'cashRegisters');
    const cr = await this.prisma.cashRegister.create({
      data: {
        ownerId,
        name: dto.name,
        location: dto.location,
        isActive: true,
      },
    });
    return { cashRegister: CashRegisterSerializer.serialize(cr) };
  }

  async list(ownerId: string) {
    const items = await this.prisma.cashRegister.findMany({
      where: { ownerId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    return { items: items.map((c) => CashRegisterSerializer.serialize(c)) };
  }

  /**
   * Registers linked to the caller only, via the employee_cash_registers
   * join. A caller with no links reads `{ items: [] }` (200, never 404):
   * an empty assignment is a valid state, not a missing resource.
   */
  async listForEmployee(ownerId: string, employeeId: string) {
    const callerId = toUuidOrNull(employeeId);
    if (!callerId) return { items: [] };
    const items = await this.prisma.cashRegister.findMany({
      where: { ownerId, employees: { some: { employeeId: callerId } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    return { items: items.map((c) => CashRegisterSerializer.serialize(c)) };
  }

  /** Owner-scoped row or 404 — the register itself, never a 403. */
  async findById(ownerId: string, id: string) {
    const registerId = toUuidOrNull(id);
    if (!registerId) throw new NotFoundException('cash_register.not_found');
    const cr = await this.prisma.cashRegister.findFirst({
      where: { id: registerId, ownerId },
    });
    if (!cr) throw new NotFoundException('cash_register.not_found');
    return cr;
  }

  async update(ownerId: string, id: string, dto: UpdateCashRegisterDto) {
    const cr = await this.findById(ownerId, id);

    const data: Prisma.CashRegisterUpdateInput = {};
    if (dto.name !== undefined) data.name = dto.name;
    if (dto.location !== undefined) data.location = dto.location;
    if (dto.isActive !== undefined) data.isActive = dto.isActive;

    try {
      const updated = await this.prisma.cashRegister.update({
        where: { id: cr.id },
        data,
      });
      return { cashRegister: CashRegisterSerializer.serialize(updated) };
    } catch (err) {
      if (isPrismaCode(err, PRISMA_NOT_FOUND)) {
        throw new NotFoundException('cash_register.not_found');
      }
      throw err;
    }
  }

  async remove(ownerId: string, id: string) {
    const cr = await this.findById(ownerId, id);
    const openShift = await this.prisma.shift.findFirst({
      where: { cashRegisterId: cr.id, status: 'open' },
      select: { id: true },
    });
    if (openShift) {
      throw new BadRequestException('cash_register.has_open_shift');
    }

    // Shifts/orders hold `SetNull` FKs, so history outlives the register.
    await this.prisma.cashRegister.deleteMany({ where: { id: cr.id } });
    return { message: 'cash_register.deleted' };
  }

  async report(
    ownerId: string,
    id: string,
    query: { from?: string; to?: string },
  ) {
    const cr = await this.findById(ownerId, id);

    const createdAt = localDateWindow(query.from, query.to);
    const clockInAt = localDateWindow(query.from, query.to);

    // Both halves are aggregated in PostgreSQL: a register's order and shift
    // history is unbounded, and the report only needs the sums. `total` and the
    // four shift money columns are Int, so `_sum` stays a JS number (null only
    // when nothing matched) and the old arithmetic is reproduced exactly.
    const [ordersByMethod, shiftAggregate] = await Promise.all([
      this.prisma.order.groupBy({
        by: ['paymentMethod'],
        where: {
          userId: ownerId,
          cashRegisterId: cr.id,
          status: { not: 'cancelled' },
          ...(createdAt ? { createdAt } : {}),
        },
        _sum: { total: true },
        _count: { _all: true },
      }),
      this.prisma.shift.aggregate({
        where: {
          ownerId,
          cashRegisterId: cr.id,
          status: 'closed',
          ...(clockInAt ? { clockInAt } : {}),
        },
        _sum: {
          openingCash: true,
          closingCash: true,
          expectedCash: true,
          discrepancy: true,
        },
        _count: true,
      }),
    ]);

    const byMethod: Record<
      PaymentMethodKey,
      { orders: number; total: number }
    > = {
      cash: { orders: 0, total: 0 },
      card: { orders: 0, total: 0 },
      credit: { orders: 0, total: 0 },
      unknown: { orders: 0, total: 0 },
    };
    let orderCount = 0;
    let salesTotal = 0;
    for (const row of ordersByMethod) {
      const method = row.paymentMethod;
      const key: PaymentMethodKey =
        method === 'cash' || method === 'card' || method === 'credit'
          ? method
          : 'unknown';
      const total = row._sum.total ?? 0;
      const count = row._count._all;
      byMethod[key].orders += count;
      byMethod[key].total += total;
      orderCount += count;
      salesTotal += total;
    }

    const shiftSums = shiftAggregate._sum;
    const shiftTotals = {
      sessions: shiftAggregate._count,
      openingCash: shiftSums.openingCash ?? 0,
      closingCash: shiftSums.closingCash ?? 0,
      expectedCash: shiftSums.expectedCash ?? 0,
      discrepancy: shiftSums.discrepancy ?? 0,
    };

    return {
      cashRegister: CashRegisterSerializer.serialize(cr),
      orders: { count: orderCount, total: salesTotal, byMethod },
      shifts: shiftTotals,
    };
  }
}
