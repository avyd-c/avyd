import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';
import { toUuidOrNull } from '../../common/utils/uuid';
import {
  AuditEntry,
  AuditListFilter,
  AuditLogResponse,
  AuditRepository,
} from './audit.repository';
import {
  ListAuditLogsDto,
  ListTenantAuditLogsDto,
} from '../dto/list-audit-logs.dto';

/**
 * One-way door onto the audit log: `record` appends, `listAuditLogs` reads.
 * There is intentionally no update or remove — history is corrected by new
 * rows, never rewritten.
 */
@Injectable()
export class AuditService {
  constructor(private readonly auditRepository: AuditRepository) {}

  /**
   * Append one row and hand its id back: the assistant needs the id of the
   * first audit row it wrote to put on the wire. Manual/admin callers ignore
   * the return value and keep working unchanged.
   *
   * `tx` keeps the row in the caller's transaction, so a write and its audit
   * trail commit or roll back together.
   */
  async record(
    entry: AuditEntry,
    tx?: Prisma.TransactionClient,
  ): Promise<{ id: string }> {
    const created = await this.auditRepository.create(entry, tx);
    return { id: created.id };
  }

  async listAuditLogs(
    query: ListAuditLogsDto,
  ): Promise<{ items: AuditLogResponse[]; total: number }> {
    const page = query.pageNumber;
    const limit = query.pageSize;
    const skip = (page - 1) * limit;
    const filter: AuditListFilter = {};
    if (query.action !== undefined) filter.action = query.action;
    if (query.actorId !== undefined) filter.actorId = query.actorId;
    // #206: the admin view may narrow to one tenant; unset means every tenant.
    if (query.ownerId !== undefined) filter.ownerId = query.ownerId;
    return this.auditRepository.list(filter, skip, limit);
  }

  /**
   * The owner's own history (#206).
   *
   * `ownerId` comes from the verified token, never from the query: it is the
   * filter itself, so another tenant's rows are absent rather than refused.
   * The only caller-selectable filter is the action code.
   */
  async listTenantAuditLogs(
    ownerId: string,
    query: ListTenantAuditLogsDto,
  ): Promise<{ items: AuditLogResponse[]; total: number }> {
    const owner = toUuidOrNull(ownerId);
    // A malformed owner claim is an empty history, never a Prisma 500.
    if (!owner) return { items: [], total: 0 };
    const page = query.pageNumber;
    const limit = query.pageSize;
    const skip = (page - 1) * limit;
    const filter: AuditListFilter = { ownerId: owner };
    if (query.action !== undefined) filter.action = query.action;
    return this.auditRepository.list(filter, skip, limit);
  }
}
