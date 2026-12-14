import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../audit/services/audit.service';
import { withWireId, withWireIds } from '../../common/utils/wire';
import type { WithWireId } from '../../common/utils/wire';
import { CreateWaitlistEntryDto } from '../dto/create-waitlist-entry.dto';
import { UpdateWaitlistEntryDto } from '../dto/update-waitlist-entry.dto';
import { ListWaitlistEntriesDto } from '../dto/list-waitlist-entries.dto';
import { isValidWaitlistTransition } from '../reservation-status';
import type { WaitlistStatus } from '../reservation-status';
import { WaitlistRepository } from './waitlist.repository';
import type { WaitlistEntryRow } from './waitlist.repository';

/** One waitlist entry on the wire, with `_id` at the return boundary. */
export interface WaitlistEntryResponse {
  id: string;
  customerName: string;
  customerPhone: string;
  partySize: number;
  notes: string;
  status: WaitlistStatus;
  createdAt: Date;
}

/**
 * Walk-in waitlist orchestration (#278).
 *
 * Same tenancy contract as reservations: every read and write is scoped by the
 * repository, so a foreign id answers 404 exactly like a missing one. Each
 * write and its audit row share one transaction.
 */
@Injectable()
export class WaitlistService {
  constructor(
    private readonly waitlistRepo: WaitlistRepository,
    private readonly auditService: AuditService,
    private readonly prisma: PrismaService,
  ) {}

  async create(
    ownerId: string,
    dto: CreateWaitlistEntryDto,
    employeeId?: string,
  ): Promise<WithWireId<WaitlistEntryResponse>> {
    this.assertPartySize(dto.partySize);
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await this.waitlistRepo.create(
        {
          userId: ownerId,
          customerName: dto.customerName,
          customerPhone: dto.customerPhone ?? '',
          partySize: dto.partySize,
          notes: dto.notes ?? '',
        },
        tx,
      );
      await this.auditService.record(
        {
          actorId: ownerId,
          ownerId,
          action: 'table.waitlist_created',
          targetType: 'waitlist',
          targetId: created.id,
          details: {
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
  }

  async list(ownerId: string, query: ListWaitlistEntriesDto) {
    const { items, total } = await this.waitlistRepo.list(ownerId, {
      status: query.status,
      skip: (query.pageNumber - 1) * query.pageSize,
      limit: query.pageSize,
    });
    return {
      items: withWireIds(items.map((row) => this.toResponse(row))),
      total,
    };
  }

  async update(
    ownerId: string,
    dto: UpdateWaitlistEntryDto,
    employeeId?: string,
  ) {
    const existing = await this.waitlistRepo.findOwnedById(ownerId, dto.id);
    if (!existing) {
      throw new NotFoundException('table.waitlist_not_found');
    }
    const validTransition = isValidWaitlistTransition(
      existing.status as WaitlistStatus,
      dto.status,
    );
    if (!validTransition) {
      throw new BadRequestException('table.waitlist_status_invalid');
    }
    const row = await this.prisma.$transaction(async (tx) => {
      const updated = await this.waitlistRepo.updateStatus(
        ownerId,
        dto.id,
        existing.status as WaitlistStatus,
        dto.status,
        tx,
      );
      // The guarded move matched nothing: either the row is gone, or its
      // status moved out from under this request. Re-read to tell them apart;
      // neither case writes an audit row.
      if (!updated) {
        const current = await this.waitlistRepo.findOwnedById(
          ownerId,
          dto.id,
          tx,
        );
        if (current) {
          throw new BadRequestException('table.waitlist_status_invalid');
        }
        throw new NotFoundException('table.waitlist_not_found');
      }
      await this.auditService.record(
        {
          actorId: ownerId,
          ownerId,
          action: 'table.waitlist_updated',
          targetType: 'waitlist',
          targetId: updated.id,
          details: {
            from: existing.status,
            status: updated.status,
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
    const existing = await this.waitlistRepo.findOwnedById(ownerId, id);
    if (!existing) {
      throw new NotFoundException('table.waitlist_not_found');
    }
    await this.prisma.$transaction(async (tx) => {
      const deleted = await this.waitlistRepo.delete(ownerId, id, tx);
      if (!deleted) {
        throw new NotFoundException('table.waitlist_not_found');
      }
      await this.auditService.record(
        {
          actorId: ownerId,
          ownerId,
          action: 'table.waitlist_deleted',
          targetType: 'waitlist',
          targetId: id,
          details: {
            customerName: existing.customerName,
            partySize: existing.partySize,
            status: existing.status,
            ...(employeeId ? { employeeId } : {}),
          },
        },
        tx,
      );
    });
  }

  private assertPartySize(partySize: number): void {
    if (!Number.isInteger(partySize) || partySize <= 0) {
      throw new BadRequestException('table.reservation_party_size_invalid');
    }
  }

  private toResponse(row: WaitlistEntryRow): WaitlistEntryResponse {
    return {
      id: row.id,
      customerName: row.customerName,
      customerPhone: row.customerPhone,
      partySize: row.partySize,
      notes: row.notes,
      status: row.status as WaitlistStatus,
      createdAt: row.createdAt,
    };
  }
}
