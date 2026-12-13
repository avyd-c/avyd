import { Injectable } from '@nestjs/common';
import type {
  AuditTarget as PrismaAuditTarget,
  Prisma,
} from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuditAction, AuditTarget } from '../dto/list-audit-logs.dto';

export type AuditEntry = {
  actorId: string;
  /**
   * #206 tenant dimension. Nullable on the row because platform-admin events
   * belong to no business; a tenant write always sets it. A plain column, not
   * a relation: deleting a tenant must leave its history untouched.
   */
  ownerId?: string;
  action: AuditAction;
  targetType: AuditTarget;
  targetId: string;
  details?: Record<string, unknown>;
  /**
   * W0-04 trace. Plain columns, not a relation to a conversation: deleting a
   * thread must leave its audit history untouched.
   */
  source?: string;
  requestId?: string;
  conversationId?: string;
};

export type AuditLogResponse = {
  id: string;
  actorId: string;
  ownerId: string | null;
  action: AuditAction;
  targetType: AuditTarget;
  targetId: string;
  details: Record<string, unknown> | null;
  createdAt: string | null;
};

/** The subset of columns the response needs. */
type AuditRow = {
  id: string;
  actorId: string | null;
  ownerId?: string | null;
  action: string;
  targetType: string;
  targetId: string;
  details: unknown;
  createdAt: Date | string | null;
};

export interface AuditListFilter {
  action?: AuditAction;
  actorId?: string;
  /** #206: admin cross-tenant filter, or the owner's own tenant scope. */
  ownerId?: string;
}

/**
 * The query layer for the audit log. It deliberately exposes `create` and
 * `list` only: with no update or delete method there is no code path that
 * can rewrite history. Pure data access — it throws no HTTP exceptions.
 */
@Injectable()
export class AuditRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Appends one row. When `tx` is given the row joins that transaction, so a
   * caller can record a write and its audit trail atomically: a rolled-back
   * write leaves no orphaned audit row, and a failed audit rolls the write
   * back with it.
   */
  async create(entry: AuditEntry, tx?: Prisma.TransactionClient) {
    const data: Prisma.AuditLogUncheckedCreateInput = {
      actorId: entry.actorId,
      action: entry.action,
      targetType: entry.targetType as PrismaAuditTarget,
      targetId: entry.targetId,
    };
    // Platform-admin events leave it unset (NULL); tenant writes set it.
    if (entry.ownerId !== undefined) data.ownerId = entry.ownerId;
    if (entry.details !== undefined) {
      data.details = entry.details as Prisma.InputJsonValue;
    }
    if (entry.source !== undefined) data.source = entry.source;
    if (entry.requestId !== undefined) data.requestId = entry.requestId;
    if (entry.conversationId !== undefined) {
      data.conversationId = entry.conversationId;
    }
    const db: Pick<Prisma.TransactionClient, 'auditLog'> = tx ?? this.prisma;
    return db.auditLog.create({ data });
  }

  async list(
    filter: AuditListFilter,
    skip: number,
    limit: number,
  ): Promise<{ items: AuditLogResponse[]; total: number }> {
    const where: Prisma.AuditLogWhereInput = {};
    if (filter.action !== undefined) where.action = filter.action;
    if (filter.actorId !== undefined) where.actorId = filter.actorId;
    if (filter.ownerId !== undefined) where.ownerId = filter.ownerId;

    const [rows, total] = await this.prisma.$transaction([
      this.prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.auditLog.count({ where }),
    ]);

    return { items: rows.map((row) => this.toResponse(row)), total };
  }

  toResponse(row: AuditRow): AuditLogResponse {
    return {
      id: String(row.id),
      actorId: row.actorId ?? '',
      ownerId: row.ownerId ?? null,
      action: row.action as AuditAction,
      targetType: row.targetType as AuditTarget,
      targetId: String(row.targetId),
      details:
        row.details !== null &&
        typeof row.details === 'object' &&
        !Array.isArray(row.details)
          ? (row.details as Record<string, unknown>)
          : null,
      createdAt: row.createdAt ? new Date(row.createdAt).toISOString() : null,
    };
  }
}
