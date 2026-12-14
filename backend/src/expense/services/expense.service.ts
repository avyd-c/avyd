import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../audit/services/audit.service';
import { withWireId, withWireIds } from '../../common/utils/wire';
import type { WithWireId } from '../../common/utils/wire';
import { resolveDateBound } from '../../common/utils/date-range';
import { toUuidOrNull } from '../../common/utils/uuid';
import { CreateExpenseDto } from '../dto/create-expense.dto';
import { ListExpensesDto } from '../dto/list-expenses.dto';
import { UpdateExpenseDto } from '../dto/update-expense.dto';
import { ExpenseRepository } from './expense.repository';
import type { ExpenseRow } from './expense.repository';

/**
 * One expense on the wire. Deliberately not the Prisma row: the tenant key is
 * internal, and `_id` is added at the return boundary so the shape matches the
 * rest of the API.
 */
export interface ExpenseResponse {
  id: string;
  category: string;
  /** Toman, positive integer. */
  amount: number;
  date: Date;
  note: string;
  receiptMediaId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Expense ledger orchestration (#271).
 *
 * Ownership is reported as absence, never `Forbidden`: every read and write is
 * tenant-scoped in the repository, so another business's id is
 * indistinguishable from a missing one and answers 404 with the same key.
 *
 * Every write and its audit row share one transaction: an expense is never
 * committed without its trail, nor audited without being written.
 */
@Injectable()
export class ExpenseService {
  constructor(
    private readonly expenseRepo: ExpenseRepository,
    private readonly auditService: AuditService,
    private readonly prisma: PrismaService,
  ) {}

  async create(
    ownerId: string,
    dto: CreateExpenseDto,
    employeeId?: string,
  ): Promise<WithWireId<ExpenseResponse>> {
    const date = this.parseDate(dto.date);
    if (dto.receiptMediaId) {
      await this.assertReceiptMedia(ownerId, dto.receiptMediaId);
    }
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await this.expenseRepo.create(
        {
          userId: ownerId,
          category: dto.category,
          amount: dto.amount,
          date,
          note: dto.note ?? '',
          receiptMediaId: dto.receiptMediaId ?? null,
        },
        tx,
      );
      await this.auditService.record(
        {
          // The AuditLog actor FK points at a User; an employee is an
          // Employee row, so the tenant owner is the actor and the employee
          // is recorded in the details.
          actorId: ownerId,
          ownerId,
          action: 'expense.created',
          targetType: 'expense',
          targetId: created.id,
          details: {
            category: created.category,
            amount: created.amount,
            date: created.date.toISOString(),
            ...(created.receiptMediaId
              ? { receiptMediaId: created.receiptMediaId }
              : {}),
            ...(employeeId ? { employeeId } : {}),
          },
        },
        tx,
      );
      return created;
    });
    return withWireId(this.toResponse(row));
  }

  async list(ownerId: string, query: ListExpensesDto) {
    const { items, total } = await this.expenseRepo.list(ownerId, {
      from: query.from,
      to: query.to,
      category: query.category,
      search: query.search,
      skip: (query.pageNumber - 1) * query.pageSize,
      limit: query.pageSize,
    });
    return {
      items: withWireIds(items.map((row) => this.toResponse(row))),
      total,
    };
  }

  /** One owned expense, or 404 (foreign ids report identically). */
  async getById(ownerId: string, id: string) {
    const row = await this.expenseRepo.findOwnedById(ownerId, id);
    if (!row) {
      throw new NotFoundException('expense.not_found');
    }
    return withWireId(this.toResponse(row));
  }

  async update(ownerId: string, dto: UpdateExpenseDto, employeeId?: string) {
    // Ownership first: a foreign id must read as absent before any media or
    // date check can answer differently for it.
    const existing = await this.expenseRepo.findOwnedById(ownerId, dto.id);
    if (!existing) {
      throw new NotFoundException('expense.not_found');
    }
    // Nothing to change is a client mistake, not a silent no-op: an empty
    // Prisma `data` is not a meaningful write and would still mint an audit row.
    const hasChange =
      dto.category !== undefined ||
      dto.amount !== undefined ||
      dto.date !== undefined ||
      dto.note !== undefined ||
      dto.receiptMediaId !== undefined;
    if (!hasChange) {
      throw new BadRequestException('expense.nothing_to_update');
    }
    const date = dto.date !== undefined ? this.parseDate(dto.date) : undefined;
    if (dto.receiptMediaId) {
      await this.assertReceiptMedia(ownerId, dto.receiptMediaId);
    }

    const row = await this.prisma.$transaction(async (tx) => {
      const updated = await this.expenseRepo.update(
        ownerId,
        dto.id,
        {
          category: dto.category,
          amount: dto.amount,
          date,
          note: dto.note,
          // `null` clears the receipt; `undefined` leaves it untouched.
          receiptMediaId: dto.receiptMediaId,
        },
        tx,
      );
      // Lost a race with a delete: the guarded update matched nothing, so no
      // audit row may be written either.
      if (!updated) {
        throw new NotFoundException('expense.not_found');
      }
      const changes: Record<string, unknown> = {};
      if (dto.category !== undefined) changes.category = dto.category;
      if (dto.amount !== undefined) changes.amount = dto.amount;
      if (date !== undefined) changes.date = date.toISOString();
      if (dto.note !== undefined) changes.note = dto.note;
      if (dto.receiptMediaId !== undefined) {
        changes.receiptMediaId = dto.receiptMediaId;
      }
      await this.auditService.record(
        {
          actorId: ownerId,
          ownerId,
          action: 'expense.updated',
          targetType: 'expense',
          targetId: updated.id,
          details: {
            ...changes,
            ...(employeeId ? { employeeId } : {}),
          },
        },
        tx,
      );
      return updated;
    });
    return withWireId(this.toResponse(row));
  }

  async remove(
    ownerId: string,
    id: string,
    employeeId?: string,
  ): Promise<void> {
    const existing = await this.expenseRepo.findOwnedById(ownerId, id);
    if (!existing) {
      throw new NotFoundException('expense.not_found');
    }
    await this.prisma.$transaction(async (tx) => {
      const deleted = await this.expenseRepo.delete(ownerId, id, tx);
      // Lost a race with another delete: nothing was removed, so nothing is
      // audited.
      if (!deleted) {
        throw new NotFoundException('expense.not_found');
      }
      await this.auditService.record(
        {
          actorId: ownerId,
          ownerId,
          action: 'expense.deleted',
          targetType: 'expense',
          targetId: id,
          details: {
            category: existing.category,
            amount: existing.amount,
            date: existing.date.toISOString(),
            ...(existing.receiptMediaId
              ? { receiptMediaId: existing.receiptMediaId }
              : {}),
            ...(employeeId ? { employeeId } : {}),
          },
        },
        tx,
      );
    });
  }

  /**
   * Date normalization shared by create and update: a bare `YYYY-MM-DD` is
   * the local start of that day (the same expansion the list filter uses), a
   * full ISO string is the instant it parses to.
   *
   * A non-string (a JSON `null` slips past `@IsOptional` shapes) is rejected
   * before parsing: `new Date(null)` is the epoch, which would silently
   * rewrite the date to 1970-01-01. The DTO already rejects it; the service is
   * also called directly.
   */
  private parseDate(value: string): Date {
    if (typeof value !== 'string' || value.length === 0) {
      throw new BadRequestException('expense.date_invalid');
    }
    const date = resolveDateBound(value, 'from');
    if (Number.isNaN(date.getTime())) {
      throw new BadRequestException('expense.date_invalid');
    }
    return date;
  }

  /**
   * A receipt must be a media row of the SAME tenant: the FK alone proves the
   * id exists, not who owns it. Foreign and unknown ids answer identically
   * (404), so no other business's library is ever named.
   */
  private async assertReceiptMedia(
    ownerId: string,
    mediaId: string,
  ): Promise<void> {
    const uid = toUuidOrNull(ownerId);
    const mid = toUuidOrNull(mediaId);
    const media =
      uid && mid
        ? await this.prisma.media.findFirst({
            where: { id: mid, ownerId: uid },
            select: { id: true },
          })
        : null;
    if (!media) {
      throw new NotFoundException('expense.receipt_media_not_found');
    }
  }

  private toResponse(row: ExpenseRow): ExpenseResponse {
    return {
      id: row.id,
      category: row.category,
      amount: row.amount,
      date: row.date,
      note: row.note,
      receiptMediaId: row.receiptMediaId ?? null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }
}
