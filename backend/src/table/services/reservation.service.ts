import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../audit/services/audit.service';
import { withWireId, withWireIds } from '../../common/utils/wire';
import type { WithWireId } from '../../common/utils/wire';
import type { Prisma } from '../../generated/prisma/client';
import { CreateReservationDto } from '../dto/create-reservation.dto';
import { UpdateReservationDto } from '../dto/update-reservation.dto';
import { ListReservationsDto } from '../dto/list-reservations.dto';
import { isValidReservationTransition } from '../reservation-status';
import type { ReservationStatus } from '../reservation-status';
import { ReservationRepository } from './reservation.repository';
import type { ReservationRow } from './reservation.repository';

/**
 * One reservation on the wire. The tenant key stays internal; `_id` is added at
 * the return boundary like every other root object.
 */
export interface ReservationResponse {
  id: string;
  tableId: string | null;
  customerName: string;
  customerPhone: string;
  startsAt: Date;
  endsAt: Date;
  partySize: number;
  notes: string;
  status: ReservationStatus;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Reservation orchestration (#278).
 *
 * Ownership is reported as absence, never `Forbidden`: every repository read is
 * tenant-scoped, so another business's id is indistinguishable from a missing
 * one and answers 404 with the same key.
 *
 * The capacity and overlap checks and their write share one transaction: a
 * rejected booking writes no row, and no row is committed without its audit
 * trail. The count-then-write overlap check is advisory only - two concurrent
 * bookings can both count zero - so the `reservations_no_overlap` exclusion
 * constraint (#504) is the authority; a violation is mapped back to the same
 * 409 the sequential check returns.
 */
@Injectable()
export class ReservationService {
  constructor(
    private readonly reservationRepo: ReservationRepository,
    private readonly auditService: AuditService,
    private readonly prisma: PrismaService,
  ) {}

  async create(
    ownerId: string,
    dto: CreateReservationDto,
    employeeId?: string,
  ): Promise<WithWireId<ReservationResponse>> {
    const startsAt = this.parseDate(dto.startsAt);
    const endsAt = this.parseDate(dto.endsAt);
    this.assertWindow(startsAt, endsAt);
    this.assertPartySize(dto.partySize);
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const table = await this.reservationRepo.findOwnedTable(
          ownerId,
          dto.tableId,
          tx,
        );
        if (!table) {
          throw new NotFoundException('table.not_found');
        }
        if (dto.partySize > table.capacity) {
          throw new BadRequestException('table.reservation_capacity_exceeded');
        }
        await this.assertNoOverlap(
          ownerId,
          dto.tableId,
          startsAt,
          endsAt,
          undefined,
          tx,
        );
        const created = await this.reservationRepo.create(
          {
            userId: ownerId,
            tableId: dto.tableId,
            customerName: dto.customerName,
            customerPhone: dto.customerPhone ?? '',
            startsAt,
            endsAt,
            partySize: dto.partySize,
            notes: dto.notes ?? '',
          },
          tx,
        );
        await this.auditService.record(
          {
            actorId: ownerId,
            ownerId,
            action: 'table.reservation_created',
            targetType: 'reservation',
            targetId: created.id,
            details: {
              tableId: created.tableId,
              startsAt: created.startsAt.toISOString(),
              endsAt: created.endsAt.toISOString(),
              partySize: created.partySize,
              status: created.status,
              ...(employeeId ? { employeeId } : {}),
            },
          },
          tx,
        );
        return created;
      });
      return withWireId(this.toResponse(row));
    } catch (err) {
      this.throwIfOverlapViolation(err);
      throw err;
    }
  }

  async list(ownerId: string, query: ListReservationsDto) {
    const { items, total } = await this.reservationRepo.list(ownerId, {
      status: query.status,
      tableId: query.tableId,
      skip: (query.pageNumber - 1) * query.pageSize,
      limit: query.pageSize,
    });
    return {
      items: withWireIds(items.map((row) => this.toResponse(row))),
      total,
    };
  }

  /** One owned reservation, or 404 (foreign ids report identically). */
  async getById(ownerId: string, id: string) {
    const row = await this.reservationRepo.findOwnedById(ownerId, id);
    if (!row) {
      throw new NotFoundException('table.reservation_not_found');
    }
    return withWireId(this.toResponse(row));
  }

  async update(
    ownerId: string,
    dto: UpdateReservationDto,
    employeeId?: string,
  ) {
    // Ownership first: a foreign id must read as absent before any window or
    // status check can answer differently for it.
    const existing = await this.reservationRepo.findOwnedById(ownerId, dto.id);
    if (!existing) {
      throw new NotFoundException('table.reservation_not_found');
    }

    const startsAt =
      dto.startsAt !== undefined
        ? this.parseDate(dto.startsAt)
        : existing.startsAt;
    const endsAt =
      dto.endsAt !== undefined ? this.parseDate(dto.endsAt) : existing.endsAt;
    this.assertWindow(startsAt, endsAt);

    const partySize = dto.partySize ?? existing.partySize;
    this.assertPartySize(partySize);

    const tableId = dto.tableId !== undefined ? dto.tableId : existing.tableId;
    const statusChanged =
      dto.status !== undefined && dto.status !== existing.status;
    if (
      statusChanged &&
      !isValidReservationTransition(
        existing.status as ReservationStatus,
        dto.status as ReservationStatus,
      )
    ) {
      throw new BadRequestException('table.reservation_status_invalid');
    }

    const hasChange =
      dto.tableId !== undefined ||
      dto.customerName !== undefined ||
      dto.customerPhone !== undefined ||
      dto.startsAt !== undefined ||
      dto.endsAt !== undefined ||
      dto.partySize !== undefined ||
      dto.notes !== undefined ||
      statusChanged;
    // Nothing to change is a client mistake, not a silent no-op: an empty
    // Prisma `data` is not a meaningful write and would still mint an audit row.
    if (!hasChange) {
      throw new BadRequestException('table.reservation_nothing_to_update');
    }

    // A moved window, table, party or status can create a new conflict; a
    // note-only edit cannot, so it is not re-validated against legacy overlaps.
    // Capacity/overlap only matter when the booking's table, window or party
    // actually moves; a pure status change never creates a new conflict
    // (#562). The target status no longer skips the check when they do.
    const locationOrPartyChanged =
      dto.tableId !== undefined ||
      dto.startsAt !== undefined ||
      dto.endsAt !== undefined ||
      dto.partySize !== undefined;

    try {
      const row = await this.prisma.$transaction(async (tx) => {
        if (tableId) {
          const table = await this.reservationRepo.findOwnedTable(
            ownerId,
            tableId,
            tx,
          );
          if (!table) {
            throw new NotFoundException('table.not_found');
          }
          if (locationOrPartyChanged) {
            if (partySize > table.capacity) {
              throw new BadRequestException(
                'table.reservation_capacity_exceeded',
              );
            }
            await this.assertNoOverlap(
              ownerId,
              tableId,
              startsAt,
              endsAt,
              existing.id,
              tx,
            );
          }
        }
        const updated = await this.reservationRepo.update(
          ownerId,
          dto.id,
          {
            tableId: dto.tableId,
            customerName: dto.customerName,
            customerPhone: dto.customerPhone,
            startsAt: dto.startsAt !== undefined ? startsAt : undefined,
            endsAt: dto.endsAt !== undefined ? endsAt : undefined,
            partySize: dto.partySize,
            notes: dto.notes,
            status: statusChanged ? dto.status : undefined,
            // The write only lands if the row still carries the status the
            // transition was validated against above.
            expectedStatus: statusChanged
              ? (existing.status as ReservationStatus)
              : undefined,
          },
          tx,
        );
        // The guarded write matched nothing: either the row is gone, or its
        // status moved out from under this request. Re-read to tell them
        // apart; neither case writes an audit row.
        if (!updated) {
          const current = await this.reservationRepo.findOwnedById(
            ownerId,
            dto.id,
            tx,
          );
          if (current) {
            throw new BadRequestException('table.reservation_status_invalid');
          }
          throw new NotFoundException('table.reservation_not_found');
        }
        const changes: Record<string, unknown> = {};
        if (dto.tableId !== undefined) changes.tableId = dto.tableId;
        if (dto.customerName !== undefined) {
          changes.customerName = dto.customerName;
        }
        if (dto.customerPhone !== undefined) {
          changes.customerPhone = dto.customerPhone;
        }
        if (dto.startsAt !== undefined) {
          changes.startsAt = startsAt.toISOString();
        }
        if (dto.endsAt !== undefined) {
          changes.endsAt = endsAt.toISOString();
        }
        if (dto.partySize !== undefined) changes.partySize = dto.partySize;
        if (dto.notes !== undefined) changes.notes = dto.notes;
        if (statusChanged) changes.status = dto.status;
        await this.auditService.record(
          {
            actorId: ownerId,
            ownerId,
            action: 'table.reservation_updated',
            targetType: 'reservation',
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
    } catch (err) {
      this.throwIfOverlapViolation(err);
      throw err;
    }
  }

  async remove(
    ownerId: string,
    id: string,
    employeeId?: string,
  ): Promise<void> {
    const existing = await this.reservationRepo.findOwnedById(ownerId, id);
    if (!existing) {
      throw new NotFoundException('table.reservation_not_found');
    }
    await this.prisma.$transaction(async (tx) => {
      const deleted = await this.reservationRepo.delete(ownerId, id, tx);
      // Lost a race with another delete: nothing was removed, so nothing is
      // audited.
      if (!deleted) {
        throw new NotFoundException('table.reservation_not_found');
      }
      await this.auditService.record(
        {
          actorId: ownerId,
          ownerId,
          action: 'table.reservation_deleted',
          targetType: 'reservation',
          targetId: id,
          details: {
            tableId: existing.tableId,
            customerName: existing.customerName,
            startsAt: existing.startsAt.toISOString(),
            endsAt: existing.endsAt.toISOString(),
            status: existing.status,
            ...(employeeId ? { employeeId } : {}),
          },
        },
        tx,
      );
    });
  }

  // ---------------------------------------------------------------- helpers

  /**
   * ISO string → instant. The DTO already rejects unparseable strings; the
   * service is also called directly, and `new Date(null)` would be the epoch.
   */
  private parseDate(value: string): Date {
    if (typeof value !== 'string' || value.length === 0) {
      throw new BadRequestException('table.reservation_time_invalid');
    }
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      throw new BadRequestException('table.reservation_time_invalid');
    }
    return date;
  }

  /** The window is half-open and non-empty: `startsAt` strictly before `endsAt`. */
  private assertWindow(startsAt: Date, endsAt: Date): void {
    const start = startsAt.getTime();
    const end = endsAt.getTime();
    if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end) {
      throw new BadRequestException('table.reservation_time_invalid');
    }
  }

  private assertPartySize(partySize: number): void {
    if (!Number.isInteger(partySize) || partySize <= 0) {
      throw new BadRequestException('table.reservation_party_size_invalid');
    }
  }

  /**
   * Refuses a second non-cancelled booking overlapping [startsAt, endsAt) on
   * the same table. 409: the request conflicts with existing state, the route
   * and the table are fine.
   */
  private async assertNoOverlap(
    ownerId: string,
    tableId: string,
    startsAt: Date,
    endsAt: Date,
    excludeId: string | undefined,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    const overlapping = await this.reservationRepo.countOverlapping(
      ownerId,
      tableId,
      startsAt,
      endsAt,
      excludeId,
      tx,
    );
    if (overlapping > 0) {
      throw new ConflictException('table.reservation_overlap');
    }
  }

  /**
   * Maps the reservations_no_overlap exclusion violation to the same 409 the
   * sequential check returns; anything else keeps propagating.
   */
  private throwIfOverlapViolation(err: unknown): void {
    if (this.isOverlapViolation(err)) {
      throw new ConflictException('table.reservation_overlap');
    }
  }

  /**
   * Whether a database error is the reservations_no_overlap exclusion
   * violation (PostgreSQL SQLSTATE 23P01), however the client wrapped it.
   *
   * Prisma 7 + the pg driver adapter has no mapping for 23P01: the adapter
   * keeps it as a generic `postgres` error and the client raises `P2039` with
   * the adapter error under `meta.driverAdapterError` (its `cause` carries the
   * original SQLSTATE). A raw query reports `P2010`, an older engine `P2004`,
   * and a bare driver error carries the SQLSTATE as its own `code`; every
   * shape is read structurally and the message text is the last resort.
   */
  private isOverlapViolation(err: unknown): boolean {
    if (typeof err !== 'object' || err === null) return false;
    const error = err as { code?: unknown; message?: unknown; meta?: unknown };
    if (error.code === '23P01') return true;
    const meta =
      typeof error.meta === 'object' && error.meta !== null
        ? (error.meta as Record<string, unknown>)
        : {};
    if (meta.code === '23P01') return true;
    const adapter = meta.driverAdapterError;
    const cause =
      typeof adapter === 'object' && adapter !== null
        ? (adapter as { cause?: unknown }).cause
        : undefined;
    if (typeof cause === 'object' && cause !== null) {
      const { code, originalCode } = cause as {
        code?: unknown;
        originalCode?: unknown;
      };
      if (code === '23P01' || originalCode === '23P01') return true;
    }
    const text = [error.message, meta.message, meta.database_error]
      .filter((value): value is string => typeof value === 'string')
      .join(' ');
    return text.includes('23P01') || text.includes('reservations_no_overlap');
  }

  private toResponse(row: ReservationRow): ReservationResponse {
    return {
      id: row.id,
      tableId: row.tableId ?? null,
      customerName: row.customerName,
      customerPhone: row.customerPhone,
      startsAt: row.startsAt,
      endsAt: row.endsAt,
      partySize: row.partySize,
      notes: row.notes,
      status: row.status as ReservationStatus,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }
}
