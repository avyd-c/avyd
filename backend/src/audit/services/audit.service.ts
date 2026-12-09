import { Injectable } from '@nestjs/common';
import {
  AuditEntry,
  AuditListFilter,
  AuditLogResponse,
  AuditRepository,
} from './audit.repository';
import { ListAuditLogsDto } from '../dto/list-audit-logs.dto';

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
   */
  async record(entry: AuditEntry): Promise<{ id: string }> {
    const created = await this.auditRepository.create(entry);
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
    return this.auditRepository.list(filter, skip, limit);
  }
}
